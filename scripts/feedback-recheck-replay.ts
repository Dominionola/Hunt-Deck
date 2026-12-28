/**
 * Deterministic feedback-recheck demo/replay using the in-memory store.
 * No database writes and no real mailbox calls.
 *
 *   npx tsx scripts/feedback-recheck-replay.ts
 *
 * Shows:
 *  - release proof + affected + notified + held + reopened counts
 *  - one person gets the one-line fix notice in their original thread
 *  - a never-replied person gets it standalone
 *  - one uncertain-version person is held with a draft
 *  - one still-broken reply is replayed twice -> exactly one reopening
 */
import { createInMemoryFeedbackLoopStore } from "../src/services/feedbackLoop/memoryStore";
import { approveFeedbackLoop, patchFeedbackLoopCase } from "../src/services/feedbackLoop/service";
import { runFeedbackLoopCheck } from "../src/services/feedbackLoop/runCheck";
import { getFeedbackLoopStatus } from "../src/services/feedbackLoop/status";
import { createMemoryMailbox, deterministicRfcMessageId } from "../src/services/feedbackLoop/mailbox";
import type { ReleaseLookup } from "../src/services/feedbackLoop/releaseLookup";
import type { NewCaseInput } from "../src/services/feedbackLoop/store";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const SECOND_ID = "22222222-2222-4222-8222-222222222222";
const THIRD_ID = "33333333-3333-4333-8333-333333333333";
const OWNER_EMAIL = "owner@example.com";
const SECOND_EMAIL = "second@example.com";
const THIRD_EMAIL = "third@example.com";
const FIX_REF = "https://github.com/Dominionola/Hunt-Deck/pull/42";
const RELEASE = "v1.1.0";
const T0 = new Date("2026-12-27T10:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

const users = [
  { id: "user-1", authSubject: OWNER_ID, email: OWNER_EMAIL },
  { id: "user-2", authSubject: SECOND_ID, email: SECOND_EMAIL },
  { id: "user-3", authSubject: THIRD_ID, email: THIRD_EMAIL },
];

async function main() {
  const store = createInMemoryFeedbackLoopStore({ users });
  await approveFeedbackLoop(store, "Dominion", at(1));
  const mailbox = createMemoryMailbox();

  const mkCase = (overrides: Partial<NewCaseInput> & Pick<NewCaseInput, "signedInId" | "attemptId" | "appVersion">): Promise<Awaited<ReturnType<typeof store.createCase>>> => {
    const user = users.find((u) => u.authSubject === overrides.signedInId)!;
    return store.createCase({
      userId: user.id,
      verifiedEmail: user.email,
      identityStatus: "matched",
      step: "export_download",
      reason: "failed_result",
      subjectId: "app-demo",
      stage: "FLAGGED",
      holdReason: null,
      expectedResult: "842 items",
      actualResult: "500 of 842 items",
      expectedCount: 842,
      actualCount: 500,
      evidenceCount: 1,
      firstSignalAt: at(0),
      lastSignalAt: at(2),
      flaggedAt: at(5),
      verifiedAt: at(4),
      verifiedState: "not_finished",
      ...overrides,
    });
  };

  const source = await mkCase({ signedInId: OWNER_ID, attemptId: "A-source", appVersion: "1.0.0" });
  const neverReplied = await mkCase({ signedInId: SECOND_ID, attemptId: "B-never-replied", appVersion: "1.0.0" });
  const uncertain = await mkCase({ signedInId: THIRD_ID, attemptId: "C-unknown-version", appVersion: "unknown" });

  // Source person's original thread.
  const initial = await mailbox.sendMessage({
    to: OWNER_EMAIL,
    subject: "About your Export",
    body: "I saw your Export stop at 500 of 842.\nMy guess is you needed Excel instead of a CSV.\nDominion",
    rfcMessageId: deterministicRfcMessageId(source.id),
  });
  await store.updateCase(source.id, { mailbox: initial.mailbox, messageId: initial.messageId, threadId: initial.threadId, emailedAt: at(6) });
  await patchFeedbackLoopCase(store, neverReplied.id, { action: "advance" }); // EMAILED, never replied
  await patchFeedbackLoopCase(store, uncertain.id, { action: "advance" });

  await patchFeedbackLoopCase(store, source.id, { action: "advance" }); // EMAILED
  await patchFeedbackLoopCase(store, source.id, { action: "advance", correctionText: "Export stopped at 500 of 842." });
  await patchFeedbackLoopCase(store, source.id, { action: "advance", fixProposalRef: FIX_REF });
  await patchFeedbackLoopCase(store, source.id, { action: "advance", releaseVersion: RELEASE });

  await store.upsertReleaseProof({
    step: "export_download",
    releaseVersion: RELEASE,
    fixProposalRef: FIX_REF,
    verified: true,
    method: "live_action",
    evidence: "Test account exported 842 of 842 rows on live v1.1.0.",
    testAccount: "test-account@huntdeck.app",
    checkedAt: at(25),
  });

  const releaseLookup: ReleaseLookup = {
    async checkIncluded() {
      return {
        ok: true,
        merged: true,
        includedInRelease: true,
        detail: "included_in_v1.1.0",
        mergeCommitSha: "demo-merge-sha",
        releaseRef: RELEASE,
      };
    },
  };
  const allowedRecipients = new Set([OWNER_EMAIL, SECOND_EMAIL]);
  const verifier = async () => ({ state: "not_finished" as const, observedAt: at(24) });
  const baseDeps = {
    store,
    mailbox,
    mode: "live" as const,
    allowedRecipients,
    verifier,
    releaseLookup,
  };

  const first = await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(30) });
  const afterFirst = await store.getCaseById(source.id);

  // One still-broken reply in the closed source thread, then replay the same
  // reply across two check runs (same message ID) -> single reopening.
  mailbox.deliverReply(afterFirst!.fixNoticeThreadId!, {
    from: OWNER_EMAIL,
    body: "Still broken on v1.1.0 — the export stopped at 500 of 842 again.",
  });
  const replayOne = await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(40) });
  const replayTwo = await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(50) });
  const reopenedCase = await store.getCaseById(source.id);
  const transitions = await store.listTransitions(source.id);
  const replies = await store.listRepliesByCase(source.id);
  const status = await getFeedbackLoopStatus({ store, mode: "live", now: at(55) });

  const reopeningTransitions = transitions.filter((t) => t.fromStage === "CLOSED" && t.toStage === "CORRECTED").length;
  const output = {
    release: { fixProposalRef: FIX_REF, releaseVersion: RELEASE, proof: "live_action", mergedIncluded: true },
    firstRun: {
      releaseProof: first.releaseProof,
      affected: first.affected,
      notified: first.notified,
      held: first.held,
      reopened: first.reopened,
      drafts: first.drafts,
      sent: first.sent,
      elapsedMinutes: first.elapsedMinutes,
      nextCheckAt: first.nextCheckAt,
    },
    replyReplay: {
      replayOneReopened: replayOne.reopened,
      replayTwoReopened: replayTwo.reopened,
      reopenCount: reopenedCase?.reopenCount,
      singleReopening: replayOne.reopened === 1 && replayTwo.reopened === 0 && reopenedCase?.reopenCount === 1 && reopeningTransitions === 1,
      replyRecords: replies.length,
      reopenedStage: reopenedCase?.stage,
      threadKept: reopenedCase?.fixNoticeThreadId === afterFirst?.fixNoticeThreadId,
    },
    notices: store.dump().notices.map((n) => ({
      personKey: n.personKey,
      status: n.status,
      inOriginalThread: n.inOriginalThread,
      threadId: n.threadId,
      body: n.body,
    })),
    status: {
      elapsedMinutes: status.elapsedMinutes,
      releaseProof: status.releaseProof,
      affected: status.affected,
      notified: status.notified,
      held: status.held,
      reopened: status.reopened,
      drafts: status.drafts,
    },
  };
  console.log(JSON.stringify(output, null, 2));

  const ok =
    first.releaseProof === 1 &&
    first.affected === 2 &&
    first.notified === 2 &&
    first.held === 1 &&
    first.drafts === 1 &&
    replayOne.reopened === 1 &&
    replayTwo.reopened === 0 &&
    reopeningTransitions === 1;
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
