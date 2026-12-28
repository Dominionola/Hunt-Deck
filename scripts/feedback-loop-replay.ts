/**
 * Deterministic demo / verification of the feedback loop using an in-memory
 * store and synthetic anonymous events. No database writes, no emails.
 *
 *   npx tsx scripts/feedback-loop-replay.ts
 *
 * Scenario:
 *  - One failed attempt is replayed twice: EXPORT started, FINISH claimed
 *    success while 500 of 842 rows arrived. It must produce exactly ONE case,
 *    stay in test mode, send ZERO emails, and advance nextCheckAt by 10 min.
 *  - One successful attempt is replayed: START then FINISH 1/1 (apply job).
 *    It must not produce a case.
 */
import { createInMemoryFeedbackLoopStore } from "../src/services/feedbackLoop/memoryStore";
import { runFeedbackLoopCheck } from "../src/services/feedbackLoop/runCheck";
import { getFeedbackLoopStatus } from "../src/services/feedbackLoop/status";
import type { FeedbackEventSource } from "../src/services/feedbackLoop/eventSources";
import type { FeedbackEventInput } from "../src/services/feedbackLoop/types";

const SIGNED_IN_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_EMAIL = "owner@example.com";
const T0 = new Date("2026-12-26T10:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

const failedAttemptEvents: FeedbackEventInput[] = [
  {
    eventId: "evt-export-start-1",
    signedInId: SIGNED_IN_ID,
    step: "export_download",
    attemptId: "attempt-export-1",
    kind: "START",
    occurredAt: at(0),
    appVersion: "demo-1.0.0",
  },
  {
    eventId: "evt-export-finish-1",
    signedInId: SIGNED_IN_ID,
    step: "export_download",
    attemptId: "attempt-export-1",
    kind: "FINISH",
    occurredAt: at(3),
    success: true, // claims success, but counts show a partial download
    expectedCount: 842,
    actualCount: 500,
    appVersion: "demo-1.0.0",
  },
];

const successfulAttemptEvents: FeedbackEventInput[] = [
  {
    eventId: "evt-apply-start-1",
    signedInId: SIGNED_IN_ID,
    step: "apply_job",
    attemptId: "attempt-apply-1",
    kind: "START",
    occurredAt: at(1),
    subjectId: "application-demo-1",
    appVersion: "demo-1.0.0",
  },
  {
    eventId: "evt-apply-finish-1",
    signedInId: SIGNED_IN_ID,
    step: "apply_job",
    attemptId: "attempt-apply-1",
    kind: "FINISH",
    occurredAt: at(4),
    success: true,
    expectedCount: 1,
    actualCount: 1,
    subjectId: "application-demo-1",
    appVersion: "demo-1.0.0",
  },
];

async function main() {
  const store = createInMemoryFeedbackLoopStore({
    users: [{ id: "user-demo", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
  });

  // Both attempts were recorded directly by the app.
  store.seedEvents([...failedAttemptEvents, ...successfulAttemptEvents]);

  let senderCalls = 0;
  // Replays run in test mode, so no mailbox may be touched.
  const mailbox = {
    name: "gmail",
    async sendMessage(): Promise<never> {
      senderCalls++;
      throw new Error("Mailbox must never be called in test mode.");
    },
    async getSentMessage() {
      return null;
    },
    async findSentByRfcMessageId() {
      return null;
    },
    async checkThread(threadId: string, sentMessageId: string) {
      void sentMessageId;
      return { threadId, readable: false, replyFound: false, replyMessageId: null, messages: [] };
    },
  };
  const allowedRecipients = new Set([OWNER_EMAIL]);

  // First check: analytics returns the same events late (deduped by eventId).
  const analyticsSource: FeedbackEventSource = {
    async fetchEvents() {
      return [...failedAttemptEvents, ...successfulAttemptEvents].map((event) => ({
        ...event,
        source: "posthog",
      }));
    },
  };

  const first = await runFeedbackLoopCheck({
    store,
    analyticsSource,
    mode: "test",
    clock: () => at(5),
    allowedRecipients,
    mailbox,
    // Verified current result: the partial export was not finished later.
    verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
  });

  // Second check 10 minutes later: analytics is empty/late, so the check reads
  // the same events straight from the app store. It must merge, not duplicate.
  const lateAnalyticsSource: FeedbackEventSource = {
    async fetchEvents() {
      return [];
    },
  };
  const second = await runFeedbackLoopCheck({
    store,
    analyticsSource: lateAnalyticsSource,
    mode: "test",
    clock: () => at(15),
    allowedRecipients,
    mailbox,
    verifier: async () => ({ state: "not_finished", observedAt: at(14) }),
  });

  const status = await getFeedbackLoopStatus({ store, mode: "test", now: at(15) });
  const dump = store.dump();

  console.log(
    JSON.stringify(
      {
        replay: {
          firstRun: {
            usedDirectAppRead: first.duplicatesIgnored > 0 && first.newCases === 1,
            eventsInserted: first.eventsInserted,
            duplicatesIgnored: first.duplicatesIgnored,
            newCases: first.newCases,
            mergedCases: first.mergedCases,
            wouldEmail: first.wouldEmail,
            sent: first.sent,
            skipped: first.skipped,
            held: first.held,
            elapsedMinutes: first.elapsedMinutes,
            releaseProof: first.releaseProof,
            affected: first.affected,
            notified: first.notified,
            reopened: first.reopened,
            drafts: first.drafts,
            emailsSent: first.emailsSent,
            oneCaseId: first.oneCase?.id ?? null,
            nextCheckAt: first.nextCheckAt,
          },
          secondRun: {
            eventsInserted: second.eventsInserted,
            newCases: second.newCases,
            mergedCases: second.mergedCases,
            wouldEmail: second.wouldEmail,
            sent: second.sent,
            skipped: second.skipped,
            held: second.held,
            elapsedMinutes: second.elapsedMinutes,
            releaseProof: second.releaseProof,
            affected: second.affected,
            notified: second.notified,
            reopened: second.reopened,
            drafts: second.drafts,
            emailsSent: second.emailsSent,
            oneCaseId: second.oneCase?.id ?? null,
            nextCheckAt: second.nextCheckAt,
          },
          assertions: {
            oneCaseForFailedAttempt: dump.cases.length === 1,
            successfulAttemptNotFlagged: dump.cases.every((c) => c.attemptId !== "attempt-apply-1"),
            failedResultSaved: status.oneCase?.expectedCount === 842 && status.oneCase?.actualCount === 500,
            appVersionSaved: status.oneCase?.appVersion === "demo-1.0.0",
            zeroEmails: status.emailsSent === 0 && senderCalls === 0,
            zeroEmailRows: dump.emails.length === 0,
            stageStillFlaggedInTestMode: status.oneCase?.stage === "FLAGGED",
          },
        },
        status: {
          mode: status.mode,
          elapsedMinutes: status.elapsedMinutes,
          sent: status.sent,
          skipped: status.skipped,
          held: status.held,
          releaseProof: status.releaseProof,
          affected: status.affected,
          notified: status.notified,
          reopened: status.reopened,
          drafts: status.drafts,
          emailsSent: status.emailsSent,
          approval: status.approval,
          nextCheckAt: status.state.nextCheckAt,
          counts: status.counts,
          oneCase: status.oneCase,
        },
      },
      null,
      2,
    ),
  );

  const ok =
    dump.cases.length === 1 &&
    dump.cases[0].attemptId === "attempt-export-1" &&
    status.emailsSent === 0 &&
    senderCalls === 0 &&
    first.newCases === 1 &&
    second.newCases === 0 &&
    second.mergedCases === 1;
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
