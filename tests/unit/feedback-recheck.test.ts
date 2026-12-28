import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createInMemoryFeedbackLoopStore } from "../../src/services/feedbackLoop/memoryStore";
import { approveFeedbackLoop, patchFeedbackLoopCase } from "../../src/services/feedbackLoop/service";
import { runFeedbackLoopCheck } from "../../src/services/feedbackLoop/runCheck";
import { getFeedbackLoopStatus } from "../../src/services/feedbackLoop/status";
import { createMemoryMailbox } from "../../src/services/feedbackLoop/mailbox";
import { deterministicRfcMessageId } from "../../src/services/feedbackLoop/mailbox";
import {
  buildFixNoticeLine,
  classifyStillBrokenReply,
  issueKeyFor,
} from "../../src/services/feedbackLoop/recheck";
import {
  createGitHubReleaseLookup,
  parsePullRequestRef,
  type ReleaseInclusionResult,
  type ReleaseLookup,
} from "../../src/services/feedbackLoop/releaseLookup";
import type { NewCaseInput } from "../../src/services/feedbackLoop/store";
import type { FeedbackLoopCaseRecord, FeedbackLoopNoticeRecord, ReleaseProofRecord } from "../../src/services/feedbackLoop/types";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const SECOND_ID = "22222222-2222-4222-8222-222222222222";
const THIRD_ID = "33333333-3333-4333-8333-333333333333";
const FOURTH_ID = "44444444-4444-4444-8444-444444444444";
const FIFTH_ID = "55555555-5555-4555-8555-555555555555";
const OWNER_EMAIL = "owner@example.com";
const SECOND_EMAIL = "second@example.com";
const THIRD_EMAIL = "third@example.com";
const FOURTH_EMAIL = "fourth@example.com";
const FIFTH_EMAIL = "fifth@example.com";
const FIX_REF = "https://github.com/Dominionola/Hunt-Deck/pull/42";
const RELEASE = "v1.1.0";
const T0 = new Date("2026-12-27T10:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

function newUsers() {
  return [
    { id: "user-1", authSubject: OWNER_ID, email: OWNER_EMAIL },
    { id: "user-2", authSubject: SECOND_ID, email: SECOND_EMAIL },
    { id: "user-3", authSubject: THIRD_ID, email: THIRD_EMAIL },
    { id: "user-4", authSubject: FOURTH_ID, email: FOURTH_EMAIL },
    { id: "user-5", authSubject: FIFTH_ID, email: FIFTH_EMAIL },
  ];
}

async function createCase(
  store: ReturnType<typeof createInMemoryFeedbackLoopStore>,
  overrides: Partial<NewCaseInput> & Pick<NewCaseInput, "signedInId" | "step" | "attemptId" | "reason">,
): Promise<FeedbackLoopCaseRecord> {
  const user = newUsers().find((u) => u.authSubject === overrides.signedInId);
  return store.createCase({
    userId: user?.id ?? null,
    verifiedEmail: user?.email ?? null,
    identityStatus: user ? "matched" : "unmatched",
    subjectId: "app-1",
    stage: "FLAGGED",
    holdReason: null,
    expectedResult: "842 items",
    actualResult: "500 of 842 items",
    expectedCount: 842,
    actualCount: 500,
    appVersion: "1.0.0",
    evidenceCount: 1,
    firstSignalAt: at(0),
    lastSignalAt: at(2),
    flaggedAt: at(5),
    verifiedAt: at(4),
    verifiedState: "not_finished",
    ...overrides,
  });
}

async function advanceToReleased(store: ReturnType<typeof createInMemoryFeedbackLoopStore>, caseId: string) {
  await patchFeedbackLoopCase(store, caseId, { action: "advance" }); // EMAILED
  await patchFeedbackLoopCase(store, caseId, { action: "advance", correctionText: "The export stopped halfway." });
  await patchFeedbackLoopCase(store, caseId, { action: "advance", fixProposalRef: FIX_REF });
  await patchFeedbackLoopCase(store, caseId, { action: "advance", releaseVersion: RELEASE });
}

async function addProof(store: ReturnType<typeof createInMemoryFeedbackLoopStore>, checkedAt = at(25)): Promise<ReleaseProofRecord> {
  return store.upsertReleaseProof({
    step: "export_download",
    releaseVersion: RELEASE,
    fixProposalRef: FIX_REF,
    verified: true,
    method: "live_action",
    evidence: "Test account exported 842 of 842 rows on the live v1.1.0 build.",
    testAccount: "test-account@huntdeck.app",
    checkedAt,
  });
}

function fakeLookup(result: ReleaseInclusionResult): ReleaseLookup & { calls: number } {
  const lookup = {
    calls: 0,
    async checkIncluded() {
      lookup.calls++;
      return result;
    },
  };
  return lookup;
}

const INCLUDED: ReleaseInclusionResult = {
  ok: true,
  merged: true,
  includedInRelease: true,
  detail: "included_in_v1.1.0",
  mergeCommitSha: "abc123",
  releaseRef: RELEASE,
};

describe("feedback-recheck release lookup", () => {
  it("requires merge commit inclusion in the release, not just a merged PR", async () => {
    const fetchMock = (status: string) =>
      (async (url: RequestInfo | URL) => {
        const href = String(url);
        if (href.endsWith("/pulls/42")) {
          return new Response(JSON.stringify({ merged: true, merged_at: "2026-12-27T08:00:00Z", merge_commit_sha: "abc123" }), { status: 200 });
        }
        if (href.includes("/releases/tags/v1.1.0")) {
          return new Response(JSON.stringify({ tag_name: "v1.1.0" }), { status: 200 });
        }
        if (href.includes("/compare/abc123...v1.1.0")) {
          return new Response(JSON.stringify({ status }), { status: 200 });
        }
        return new Response(null, { status: 404 });
      }) as typeof fetch;

    const included = await createGitHubReleaseLookup({ repo: "Dominionola/Hunt-Deck", fetcher: fetchMock("ahead") }).checkIncluded({
      fixProposalRef: FIX_REF,
      releaseVersion: RELEASE,
    });
    assert.equal(included.ok, true);
    assert.equal(included.merged, true);
    assert.equal(included.includedInRelease, true);

    const mergedOnly = await createGitHubReleaseLookup({ repo: "Dominionola/Hunt-Deck", fetcher: fetchMock("behind") }).checkIncluded({
      fixProposalRef: FIX_REF,
      releaseVersion: RELEASE,
    });
    assert.equal(mergedOnly.merged, true);
    assert.equal(mergedOnly.includedInRelease, false);
    assert.match(mergedOnly.detail, /does_not_contain_fix/);
  });

  it("parses PR references and rejects unmerged PRs or invalid references", async () => {
    assert.deepEqual(parsePullRequestRef("https://github.com/acme/repo/pull/7", "o/r"), { owner: "acme", repo: "repo", number: 7 });
    assert.deepEqual(parsePullRequestRef("#12", "o/r"), { owner: "o", repo: "r", number: 12 });
    assert.deepEqual(parsePullRequestRef("acme/repo#9", "o/r"), { owner: "acme", repo: "repo", number: 9 });
    assert.equal(parsePullRequestRef("not-a-pr", "o/r"), null);

    const notMerged = await createGitHubReleaseLookup({
      repo: "Dominionola/Hunt-Deck",
      fetcher: (async () => new Response(JSON.stringify({ merged: false, merged_at: null, merge_commit_sha: null }), { status: 200 })) as typeof fetch,
    }).checkIncluded({ fixProposalRef: "#42", releaseVersion: RELEASE });
    assert.equal(notMerged.merged, false);
    assert.equal(notMerged.includedInRelease, false);
  });
});

describe("feedback-recheck reply classification", () => {
  it("classifies still-broken on the same release, unrelated versions/issues, and acknowledgements", () => {
    assert.equal(
      classifyStillBrokenReply({
        body: "Still broken on v1.1.0 — export stops at 500 of 842 again.",
        releaseVersion: RELEASE,
        step: "export_download",
      }).classification,
      "still_broken",
    );
    assert.equal(
      classifyStillBrokenReply({ body: "Still failing, same error.", releaseVersion: RELEASE, step: "export_download" }).classification,
      "still_broken",
    );
    assert.equal(
      classifyStillBrokenReply({ body: "Still broken on v2.0.0.", releaseVersion: RELEASE, step: "export_download" }).classification,
      "unrelated",
    );
    assert.equal(
      classifyStillBrokenReply({ body: "Still broken on v1.1.0 — the cover letter fails.", releaseVersion: RELEASE, step: "export_download" }).classification,
      "unrelated",
    );
    assert.equal(
      classifyStillBrokenReply({ body: "Thanks, looks good now.", releaseVersion: RELEASE, step: "export_download" }).classification,
      "acknowledged",
    );
  });

  it("builds a one-line fix notice", () => {
    const line = buildFixNoticeLine({ step: "export_download" });
    assert.equal(line, "Fixed. Your export now includes every row.");
    assert.equal(line.includes("\n"), false);
    assert.equal(line.includes("?"), false);
    assert.equal(issueKeyFor({ step: "export_download", reason: "failed_result" }), "export_download:failed_result");
  });
});

describe("feedback-recheck orchestration", () => {
  async function setupReleasedScenario(options?: { allowed?: string[] }) {
    const store = createInMemoryFeedbackLoopStore({ users: newUsers() });
    await approveFeedbackLoop(store, "Dominion", at(1));
    const mailbox = createMemoryMailbox();

    const source = await createCase(store, { signedInId: OWNER_ID, step: "export_download", attemptId: "A-source", reason: "failed_result" });
    const neverReplied = await createCase(store, { signedInId: SECOND_ID, step: "export_download", attemptId: "B-never-replied", reason: "failed_result" });
    const unknownVersion = await createCase(store, { signedInId: THIRD_ID, step: "export_download", attemptId: "C-unknown", reason: "failed_result", appVersion: "unknown" });
    const otherVersion = await createCase(store, { signedInId: FOURTH_ID, step: "export_download", attemptId: "D-old-version", reason: "failed_result", appVersion: "0.9.0" });
    const unrelatedFailure = await createCase(store, { signedInId: FIFTH_ID, step: "export_download", attemptId: "E-error-burst", reason: "error_burst", appVersion: "1.0.0" });

    // Original email thread for the source case only; B never had a thread (standalone notice).
    const initial = await mailbox.sendMessage({
      to: OWNER_EMAIL,
      subject: "About your Export",
      body: "I saw your Export stop at 500 of 842.\nMy guess is you needed Excel instead of a CSV.\nDominion",
      rfcMessageId: deterministicRfcMessageId(source.id),
    });

    await advanceToReleased(store, source.id);
    await store.updateCase(source.id, {
      mailbox: initial.mailbox,
      messageId: initial.messageId,
      threadId: initial.threadId,
      emailedAt: at(6),
    });
    for (const caseRecord of [neverReplied, unknownVersion, otherVersion, unrelatedFailure]) {
      await patchFeedbackLoopCase(store, caseRecord.id, { action: "advance" }); // EMAILED, so not in flagged loop
    }

    return {
      store,
      mailbox,
      source: (await store.getCaseById(source.id))!,
      neverReplied,
      unknownVersion,
      otherVersion,
      unrelatedFailure,
      initial,
      allowedRecipients: new Set(options?.allowed ?? [OWNER_EMAIL, SECOND_EMAIL]),
    };
  }

  it("holds without live proof/live-action verification and never accepts a merged-only change", async () => {
    const { store, mailbox, source } = await setupReleasedScenario();
    const verifier = async () => ({ state: "not_finished" as const, observedAt: at(24) });

    // Lookup says included, but no live proof recorded -> hold.
    const noProof = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(30),
      allowedRecipients: new Set([OWNER_EMAIL, SECOND_EMAIL]),
      mailbox,
      verifier,
      releaseLookup: fakeLookup(INCLUDED),
    });
    assert.equal(noProof.releaseProof, 0);
    assert.equal(noProof.affected, 0);
    assert.equal(noProof.notified, 0);
    assert.equal(mailbox.sendCalls, 1); // only the initial source email from setup
    assert.equal((await store.getCaseById(source.id))?.holdReason, "live_verification_missing");

    // Live proof exists, but release comparison says the merge is not in the release -> still held.
    await addProof(store);
    const mergedOnly = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(31),
      allowedRecipients: new Set([OWNER_EMAIL, SECOND_EMAIL]),
      mailbox,
      verifier,
      releaseLookup: fakeLookup({ ok: true, merged: true, includedInRelease: false, detail: "release_does_not_contain_fix" }),
    });
    assert.equal(mergedOnly.releaseProof, 0);
    assert.equal(mergedOnly.notified, 0);
    assert.equal(mailbox.sendCalls, 1);
    assert.equal((await store.getCaseById(source.id))?.holdReason, "release_unverified");
  });

  it("notifies everyone who hit the exact failure and version, drafts uncertain/held people, closes verified cases with thread links", async () => {
    const { store, mailbox, source, initial, neverReplied, unknownVersion, otherVersion, unrelatedFailure } =
      await setupReleasedScenario();
    await addProof(store, at(25));
    const verifier = async () => ({ state: "not_finished" as const, observedAt: at(24) });
    const lookup = fakeLookup(INCLUDED);

    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(30),
      allowedRecipients: new Set([OWNER_EMAIL, SECOND_EMAIL]),
      mailbox,
      verifier,
      releaseLookup: lookup,
    });
    assert.equal(summary.releaseProof, 1);
    assert.equal(summary.affected, 2);
    assert.equal(summary.notified, 2);
    assert.equal(summary.reopened, 0);
    assert.equal(summary.drafts, 1);
    assert.equal(summary.held, 1);
    assert.equal(lookup.calls, 1);

    // Source case: notified in its original thread and closed with thread links kept.
    const sourceAfter = await store.getCaseById(source.id);
    assert.equal(sourceAfter?.stage, "CLOSED");
    assert.equal(sourceAfter?.closeReason, "fix_released_notified");
    assert.equal(sourceAfter?.fixNoticeThreadId, initial.threadId);
    assert.ok(sourceAfter?.fixNoticeMessageId);
    assert.equal(sourceAfter?.fixNoticeRelease, RELEASE);

    // Never-replied person: got a standalone one-line notice and is closed too.
    const neverAfter = await store.getCaseById(neverReplied.id);
    assert.equal(neverAfter?.stage, "CLOSED");
    assert.equal(neverAfter?.closeReason, "fix_released_notified");
    assert.ok(neverAfter?.fixNoticeThreadId);
    assert.notEqual(neverAfter?.fixNoticeThreadId, initial.threadId);

    const notices = store.dump().notices;
    const ownerNotice = notices.find((n) => n.personKey === OWNER_ID);
    const secondNotice = notices.find((n) => n.personKey === SECOND_ID);
    assert.equal(ownerNotice?.status, "sent");
    assert.equal(ownerNotice?.inOriginalThread, true);
    assert.equal(ownerNotice?.threadId, initial.threadId);
    assert.equal(ownerNotice?.body, "Fixed. Your export now includes every row.");
    assert.equal(secondNotice?.status, "sent");
    assert.equal(secondNotice?.inOriginalThread, false);
    assert.equal(secondNotice?.body, "Fixed. Your export now includes every row.");

    // Only one notice per person, issue and release: re-running sends nothing new.
    const sentCountBefore = mailbox.sendCalls;
    const rerun = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(35),
      allowedRecipients: new Set([OWNER_EMAIL, SECOND_EMAIL]),
      mailbox,
      verifier,
      releaseLookup: lookup,
    });
    assert.equal(rerun.notified, 0);
    assert.equal(rerun.releaseProof, 0);
    assert.equal(mailbox.sendCalls, sentCountBefore);
    assert.equal(store.dump().notices.filter((n) => n.status === "sent").length, 2);

    // Uncertain version held + drafted; other version and unrelated failure untouched.
    const unknownAfter = await store.getCaseById(unknownVersion.id);
    assert.equal(unknownAfter?.holdReason, "uncertain_match");
    assert.equal(unknownAfter?.stage, "EMAILED");
    const draft = notices.find((n) => n.personKey === THIRD_ID);
    assert.equal(draft?.status, "draft");
    assert.equal(store.dump().notices.some((n) => n.personKey === FOURTH_ID), false);
    assert.equal(store.dump().notices.some((n) => n.personKey === FIFTH_ID), false);
    assert.equal((await store.getCaseById(otherVersion.id))?.stage, "EMAILED");
    assert.equal((await store.getCaseById(unrelatedFailure.id))?.stage, "EMAILED");

    const status = await getFeedbackLoopStatus({ store, mode: "live", now: at(35) });
    assert.equal(status.releaseProof, 1);
    assert.equal(status.affected, 2);
    assert.equal(status.notified, 2);
    assert.equal(status.reopened, 0);
    assert.equal(status.drafts, 1);
    assert.equal(status.held, 1);
    assert.equal(status.elapsedMinutes, 0); // status checked right after the rerun at t+35
  });

  it("drafts instead of sending to a non-allowlisted or opted-out person", async () => {
    const { store, mailbox, source, neverReplied } = await setupReleasedScenario({ allowed: [OWNER_EMAIL] });
    await addProof(store, at(25));
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(30),
      allowedRecipients: new Set([OWNER_EMAIL]),
      mailbox,
      verifier: async () => ({ state: "not_finished", observedAt: at(24) }),
      releaseLookup: fakeLookup(INCLUDED),
    });
    assert.equal(summary.notified, 1);
    assert.equal(summary.affected, 2);
    assert.equal(summary.drafts, 2); // non-allowlisted second person + unknown-version draft
    assert.equal(summary.held, 2);
    assert.equal(mailbox.sent.length, 2, "initial thread message + one fix notice only");

    const heldCase = await store.getCaseById(neverReplied.id);
    assert.equal(heldCase?.holdReason, "recipient_not_allowed");
    assert.equal(heldCase?.stage, "EMAILED");
    const draft = store.dump().notices.find((n) => n.personKey === SECOND_ID);
    assert.equal(draft?.status, "draft");
    assert.equal(draft?.body, "Fixed. Your export now includes every row.");
    assert.equal((await store.getCaseById(source.id))?.stage, "CLOSED");
  });

  it("replays one still-broken reply twice and confirms a single reopening; unrelated replies do not reopen", async () => {
    const { store, mailbox, source, neverReplied } = await setupReleasedScenario();
    await addProof(store, at(25));
    const baseDeps = {
      store,
      mode: "live" as const,
      allowedRecipients: new Set([OWNER_EMAIL, SECOND_EMAIL]),
      mailbox,
      verifier: async () => ({ state: "not_finished" as const, observedAt: at(24) }),
      releaseLookup: fakeLookup(INCLUDED),
    };
    await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(30) });
    const closedSource = await store.getCaseById(source.id);
    assert.equal(closedSource?.stage, "CLOSED");
    assert.ok(closedSource?.fixNoticeThreadId);

    // One still-broken reply on the same release in the source thread.
    mailbox.deliverReply(closedSource!.fixNoticeThreadId!, {
      from: OWNER_EMAIL,
      body: "Still broken on v1.1.0 — the export stopped at 500 of 842 again.",
    });

    // Replay the same reply twice (two check runs see the same reply message).
    const first = await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(40) });
    const second = await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(50) });
    assert.equal(first.reopened, 1);
    assert.equal(second.reopened, 0);
    assert.equal(first.releaseProof, 0);

    const reopened = await store.getCaseById(source.id);
    assert.equal(reopened?.id, source.id, "same case reopened");
    assert.equal(reopened?.step, "export_download");
    assert.equal(reopened?.stage, "CORRECTED");
    assert.equal(reopened?.reopenCount, 1);
    assert.ok(reopened?.reopenedAt);
    assert.equal(reopened?.closedAt, null);
    assert.equal(reopened?.closeReason, null);
    assert.equal(reopened?.fixNoticeThreadId, closedSource?.fixNoticeThreadId, "thread links kept");
    const transitions = await store.listTransitions(source.id);
    assert.equal(
      transitions.filter((t) => t.fromStage === "CLOSED" && t.toStage === "CORRECTED").length,
      1,
      "exactly one reopening transition",
    );
    const replies = await store.listRepliesByCase(source.id);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].classification, "still_broken");

    // An unrelated reply in the second person's closed thread must not reopen that case.
    const stillClosedSecond = await store.getCaseById(neverReplied.id);
    mailbox.deliverReply(stillClosedSecond!.fixNoticeThreadId!, {
      from: SECOND_EMAIL,
      body: "Still broken on v2.0.0 — now the cover letter fails too.",
    });
    const third = await runFeedbackLoopCheck({ ...baseDeps, clock: () => at(60) });
    assert.equal(third.reopened, 0);
    const secondAfter = await store.getCaseById(neverReplied.id);
    assert.equal(secondAfter?.stage, "CLOSED");
    assert.equal(secondAfter?.reopenCount, 0);
    const secondReplies = await store.listRepliesByCase(neverReplied.id);
    assert.equal(secondReplies[0].classification, "unrelated");

    const status = await getFeedbackLoopStatus({ store, mode: "live", now: at(60) });
    assert.equal(status.reopened, 1);
    assert.equal(status.notified, 2);
  });

  it("records a release proof and a notice draft through the private store", async () => {
    const store = createInMemoryFeedbackLoopStore({ users: newUsers() });
    const proof = await store.upsertReleaseProof({
      step: "export_download",
      releaseVersion: RELEASE,
      fixProposalRef: FIX_REF,
      verified: true,
      method: "live_action",
      evidence: "Test account exported 842/842 rows on the live build.",
      testAccount: "test-account",
      checkedAt: at(25),
    });
    assert.equal((await store.findValidReleaseProof({ step: "export_download", releaseVersion: RELEASE, fixProposalRef: FIX_REF }))?.id, proof.id);
    await store.upsertReleaseProof({
      step: "export_download",
      releaseVersion: RELEASE,
      fixProposalRef: FIX_REF,
      verified: true,
      method: "merged_pr_only",
      evidence: "PR merged, no live run",
      testAccount: "test-account",
      checkedAt: at(25),
    });
    assert.equal(
      await store.findValidReleaseProof({ step: "export_download", releaseVersion: RELEASE, fixProposalRef: FIX_REF }),
      null,
      "merged-only proof is never valid",
    );
    const notice: FeedbackLoopNoticeRecord = await store.createNotice({
      personKey: OWNER_ID,
      issueKey: "export_download:failed_result",
      releaseVersion: RELEASE,
      caseId: "case-1",
      status: "draft",
      to: OWNER_EMAIL,
      subject: "Fixed: your Export",
      body: "Fixed. Your export now includes every row.",
    });
    assert.equal(notice.status, "draft");
    assert.equal(await store.countNoticesByStatus("draft"), 1);
  });
});
