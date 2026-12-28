import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectStuckSignals, FEEDBACK_LOOP_DEFAULTS } from "../../src/services/feedbackLoop/rules";
import { createInMemoryFeedbackLoopStore } from "../../src/services/feedbackLoop/memoryStore";
import { resolveVerifiedIdentity } from "../../src/services/feedbackLoop/identity";
import {
  evaluateVerification,
  createCaseVerifier,
  type AppResultLookup,
} from "../../src/services/feedbackLoop/verification";
import {
  FeedbackLoopTransitionError,
  assertStageTransition,
  canAdvance,
  canClose,
} from "../../src/services/feedbackLoop/stateMachine";
import {
  approveFeedbackLoop,
  optOutFeedbackLoop,
  patchFeedbackLoopCase,
} from "../../src/services/feedbackLoop/service";
import {
  FEEDBACK_GUESS_SIGN_OFF,
  buildWrongGuessEmail,
  validateFeedbackGuessDraft,
} from "../../src/services/feedbackLoop/draft";
import {
  createGmailMailbox,
  createMemoryMailbox,
  deterministicRfcMessageId,
  sentCopyMatches,
  type FeedbackMailbox,
} from "../../src/services/feedbackLoop/mailbox";
import { runFeedbackLoopCheck, sanitizeError } from "../../src/services/feedbackLoop/runCheck";
import { getFeedbackLoopStatus } from "../../src/services/feedbackLoop/status";
import { startFeedbackLoopScheduler } from "../../src/services/feedbackLoop/scheduler";
import {
  normalizePostHogProperties,
  createPostHogEventSource,
} from "../../src/services/feedbackLoop/eventSources";
import type { FeedbackEventInput } from "../../src/services/feedbackLoop/types";

const SIGNED_IN_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_SIGNED_IN_ID = "22222222-2222-4222-8222-222222222222";
const OWNER_EMAIL = "owner@example.com";
const T0 = new Date("2026-12-26T10:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

function evt(overrides: Partial<FeedbackEventInput> & Pick<FeedbackEventInput, "eventId" | "step" | "attemptId" | "kind">): FeedbackEventInput {
  return {
    signedInId: SIGNED_IN_ID,
    occurredAt: at(0),
    appVersion: "1.2.3",
    ...overrides,
  };
}

function failedExportEvents(): FeedbackEventInput[] {
  return [
    evt({ eventId: "evt-export-start", step: "export_download", attemptId: "attempt-export", kind: "START", occurredAt: at(0) }),
    evt({
      eventId: "evt-export-finish",
      step: "export_download",
      attemptId: "attempt-export",
      kind: "FINISH",
      occurredAt: at(2),
      success: true,
      expectedCount: 842,
      actualCount: 500,
    }),
  ];
}

function successfulAttemptEvents(): FeedbackEventInput[] {
  return [
    evt({ eventId: "evt-apply-start", step: "apply_job", attemptId: "attempt-apply", kind: "START", occurredAt: at(0), subjectId: "app-1" }),
    evt({ eventId: "evt-apply-finish", step: "apply_job", attemptId: "attempt-apply", kind: "FINISH", occurredAt: at(3), success: true, expectedCount: 1, actualCount: 1, subjectId: "app-1" }),
  ];
}

describe("feedback loop rules: detection", () => {
  it("flags a partial result as failed even when success was reported (500 of 842 is still failed)", () => {
    const result = detectStuckSignals(failedExportEvents(), { now: at(5) });
    assert.equal(result.flagged.length, 1);
    const signal = result.flagged[0];
    assert.equal(signal.reason, "failed_result");
    assert.equal(signal.expectedCount, 842);
    assert.equal(signal.actualCount, 500);
    assert.equal(signal.expectedResult, "842 items");
    assert.equal(signal.actualResult, "500 of 842 items");
    assert.equal(signal.appVersion, "1.2.3");
    assert.equal(result.pendingStarts.length, 0);
  });

  it("does not flag a successful attempt", () => {
    const result = detectStuckSignals(successfulAttemptEvents(), { now: at(60) });
    assert.equal(result.flagged.length, 0);
    assert.equal(result.pendingStarts.length, 0);
  });

  it("rechecks pending starts and flags only after the 24-hour normal pause", () => {
    const events = [
      evt({ eventId: "evt-start-1", step: "apply_job", attemptId: "attempt-1", kind: "START", occurredAt: at(0), subjectId: "app-1" }),
    ];
    const beforePause = detectStuckSignals(events, { now: at(23 * 60) });
    assert.equal(beforePause.flagged.length, 0);
    assert.equal(beforePause.pendingStarts.length, 1);
    assert.equal(beforePause.pendingStarts[0].dueAt.getTime(), at(24 * 60).getTime());

    const afterPause = detectStuckSignals(events, { now: at(24 * 60) });
    assert.equal(afterPause.flagged.length, 1);
    assert.equal(afterPause.flagged[0].reason, "started_no_finish");
    assert.equal(afterPause.pendingStarts.length, 0);
  });

  it("flags bursts of clicks, errors, and cancellations inside their windows", () => {
    const clicks = Array.from({ length: 5 }, (_, i) =>
      evt({ eventId: `click-${i}`, step: "save_job", attemptId: "a-click", kind: "CLICK", occurredAt: at(i * 0.1) }),
    );
    const clickResult = detectStuckSignals(clicks, { now: at(1) });
    assert.equal(clickResult.flagged[0]?.reason, "click_burst");
    assert.equal(clickResult.flagged[0]?.evidenceCount, 5);

    const errors = Array.from({ length: 3 }, (_, i) =>
      evt({ eventId: `err-${i}`, step: "save_job", attemptId: "a-error", kind: "ERROR", occurredAt: at(i * 2) }),
    );
    const errorResult = detectStuckSignals(errors, { now: at(10) });
    assert.equal(errorResult.flagged[0]?.reason, "error_burst");
    assert.equal(errorResult.flagged[0]?.evidenceCount, 3);

    const cancels = Array.from({ length: 2 }, (_, i) =>
      evt({ eventId: `cancel-${i}`, step: "save_job", attemptId: "a-cancel", kind: "CANCEL", occurredAt: at(i) }),
    );
    const cancelResult = detectStuckSignals(cancels, { now: at(5) });
    assert.equal(cancelResult.flagged[0]?.reason, "cancel_burst");
    assert.equal(cancelResult.flagged[0]?.evidenceCount, 2);
  });

  it("ignores duplicate eventIds and merges repeat signals by user, step and attempt", () => {
    const events = [
      ...failedExportEvents(),
      ...failedExportEvents(), // same eventIds repeated
      evt({ eventId: "err-1", step: "export_download", attemptId: "attempt-export", kind: "ERROR", occurredAt: at(1) }),
      evt({ eventId: "err-2", step: "export_download", attemptId: "attempt-export", kind: "ERROR", occurredAt: at(1.5) }),
      evt({ eventId: "err-3", step: "export_download", attemptId: "attempt-export", kind: "ERROR", occurredAt: at(2.5) }),
    ];
    const result = detectStuckSignals(events, { now: at(5) });
    assert.equal(result.flagged.length, 1);
    assert.equal(result.flagged[0].reason, "failed_result"); // higher priority than error_burst
    assert.deepEqual(result.flagged[0].reasons, ["failed_result", "error_burst"]);
    assert.equal(result.flagged[0].evidenceCount, 4);
  });

  it("keeps separate attempts as separate signals", () => {
    const events = [
      ...failedExportEvents(),
      evt({ eventId: "other-start", step: "export_download", attemptId: "attempt-export-2", kind: "START", occurredAt: at(1) }),
    ];
    const result = detectStuckSignals(events, { now: at(5) });
    assert.equal(result.flagged.length, 1);
    assert.equal(result.pendingStarts.length, 1);
    assert.equal(result.pendingStarts[0].attemptId, "attempt-export-2");
  });
});

describe("feedback loop state machine", () => {
  it("allows only sequential advancement and rejects skips", () => {
    assert.equal(canAdvance("FLAGGED", "EMAILED"), true);
    assert.equal(canAdvance("FLAGGED", "CORRECTED"), false);
    assert.equal(canAdvance("EMAILED", "CORRECTED"), true);
    assert.equal(canAdvance("NOTIFIED", "CLOSED"), false); // NOTIFIED -> CLOSED is a close, needs a reason
    assert.equal(canAdvance("CLOSED", "FLAGGED"), false);
    assert.throws(
      () => assertStageTransition("FLAGGED", "FIX_PROPOSED"),
      (error: unknown) => error instanceof FeedbackLoopTransitionError && error.code === "INVALID_TRANSITION",
    );
  });

  it("closes skips from any open stage only with a reason", () => {
    assert.equal(canClose("FLAGGED", "already_finished"), true);
    assert.equal(canClose("CORRECTED", "duplicate report"), true);
    assert.equal(canClose("FLAGGED", ""), false);
    assert.equal(canClose("CLOSED", "already closed"), false);
    assert.throws(
      () => assertStageTransition("FLAGGED", "CLOSED"),
      (error: unknown) => error instanceof FeedbackLoopTransitionError && error.code === "CLOSE_REASON_REQUIRED",
    );
  });

  it("patches a case through the full operator workflow with required evidence per stage", async () => {
    const store = createInMemoryFeedbackLoopStore();
    store.seedEvents(failedExportEvents());
    const check = await runFeedbackLoopCheck({
      store,
      mode: "test",
      clock: () => at(5),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
    });
    const caseId = check.oneCase?.id;
    assert.ok(caseId);

    await patchFeedbackLoopCase(store, caseId, { action: "advance" }); // FLAGGED -> EMAILED
    await assert.rejects(
      () => patchFeedbackLoopCase(store, caseId, { action: "advance" }), // EMAILED -> CORRECTED needs text
      /correctionText/,
    );
    await patchFeedbackLoopCase(store, caseId, { action: "advance", correctionText: "The export stopped halfway." });
    await assert.rejects(
      () => patchFeedbackLoopCase(store, caseId, { action: "advance" }), // CORRECTED -> FIX_PROPOSED needs ref
      /fixProposalRef/,
    );
    await patchFeedbackLoopCase(store, caseId, { action: "advance", fixProposalRef: "github.com/example/repo/pull/1" });
    await assert.rejects(
      () => patchFeedbackLoopCase(store, caseId, { action: "advance" }), // FIX_PROPOSED -> RELEASED needs version
      /releaseVersion/,
    );
    await patchFeedbackLoopCase(store, caseId, { action: "advance", releaseVersion: "v1.2.4" });
    await patchFeedbackLoopCase(store, caseId, { action: "advance" }); // NOTIFIED
    await assert.rejects(
      () => patchFeedbackLoopCase(store, caseId, { action: "advance" }), // closing needs reason
      /reason/i,
    );
    const closed = await patchFeedbackLoopCase(store, caseId, { action: "advance", reason: "User confirmed the export resumes." });
    assert.equal(closed.stage, "CLOSED");
    assert.equal(closed.closeReason, "User confirmed the export resumes.");
    const transitions = await store.listTransitions(caseId);
    assert.deepEqual(
      transitions.map((t) => t.toStage),
      ["FLAGGED", "EMAILED", "CORRECTED", "FIX_PROPOSED", "RELEASED", "NOTIFIED", "CLOSED"],
    );
  });

  it("closes mid-workflow as a skip with a reason", async () => {
    const store = createInMemoryFeedbackLoopStore();
    store.seedEvents(failedExportEvents());
    const check = await runFeedbackLoopCheck({
      store,
      mode: "test",
      clock: () => at(5),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
    });
    const caseId = check.oneCase!.id;
    await patchFeedbackLoopCase(store, caseId, { action: "advance" });
    const closed = await patchFeedbackLoopCase(store, caseId, { action: "close", reason: "User already fixed it on their side." });
    assert.equal(closed.stage, "CLOSED");
    assert.equal(closed.closeReason, "User already fixed it on their side.");
    const transitions = await store.listTransitions(caseId);
    assert.equal(transitions.at(-1)?.fromStage, "EMAILED");
    assert.equal(transitions.at(-1)?.toStage, "CLOSED");
  });
});

describe("feedback loop identity matching", () => {
  it("matches a verified signed-in ID to a verified directory email", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: "Owner@Example.com" }],
    });
    const result = await resolveVerifiedIdentity(SIGNED_IN_ID, {
      findVerifiedUserBySignedInId: (id) => store.findVerifiedUserBySignedInId(id),
    });
    assert.deepEqual(result, { matched: true, userId: "user-1", email: "owner@example.com" });
  });

  it("holds unknown, non-UUID, and invalid-email matches without inferring identity", async () => {
    let lookups = 0;
    const directory = {
      async findVerifiedUserBySignedInId() {
        lookups++;
        return { id: "user-bad", email: "not-an-email" };
      },
    };
    const invalidShape = await resolveVerifiedIdentity("alice@example.com", directory);
    assert.deepEqual(invalidShape, { matched: false, holdReason: "identity_unmatched" });
    assert.equal(lookups, 0, "non-UUID signed-in IDs are never queried against authSubject");

    const badEmail = await resolveVerifiedIdentity(SIGNED_IN_ID, directory);
    assert.deepEqual(badEmail, { matched: false, holdReason: "identity_unmatched" });

    const unknown = await resolveVerifiedIdentity(OTHER_SIGNED_IN_ID, {
      findVerifiedUserBySignedInId: async () => null,
    });
    assert.deepEqual(unknown, { matched: false, holdReason: "identity_unmatched" });
  });
});

describe("feedback loop verification", () => {
  const baseCase = {
    lastSignalAt: at(2),
  };

  it("closes as already finished, holds stale/unknown, and only drafts confirmed not-finished results", () => {
    assert.deepEqual(
      evaluateVerification(baseCase, { state: "finished", observedAt: at(3) }),
      { action: "close", closeReason: "already_finished" },
    );
    assert.deepEqual(
      evaluateVerification(baseCase, { state: "not_finished", observedAt: at(2) }),
      { action: "draft" },
    );
    assert.deepEqual(
      evaluateVerification(baseCase, { state: "not_finished", observedAt: at(1) }),
      { action: "hold", holdReason: "stale_verification" },
    );
    assert.deepEqual(
      evaluateVerification(baseCase, { state: "unknown", observedAt: at(5) }),
      { action: "hold", holdReason: "verification_unavailable" },
    );
  });

  it("verifies current app results per known step and returns unknown for missing/unknown subjects", async () => {
    const snapshot = {
      exists: true,
      tailoredResumeReady: true,
      coverLetterReady: false,
      applied: false,
      updatedAt: at(4),
      observedAt: at(4),
    };
    const lookup: AppResultLookup = {
      getApplicationSnapshot: async (userId, applicationId) =>
        userId === "user-1" && applicationId === "app-1" ? snapshot : null,
    };
    const verify = createCaseVerifier(lookup);
    const caseRecord = {
      userId: "user-1",
      subjectId: "app-1",
    } as Parameters<ReturnType<typeof createCaseVerifier>>[0];

    const tailor = await verify({ ...caseRecord, step: "tailor_resume" });
    assert.equal(tailor.state, "finished");
    assert.equal(tailor.observedAt.getTime(), at(4).getTime());

    const cover = await verify({ ...caseRecord, step: "tailor_cover_letter" });
    assert.equal(cover.state, "not_finished");

    const apply = await verify({ ...caseRecord, step: "apply_job" });
    assert.equal(apply.state, "not_finished");

    const unknownStep = await verify({ ...caseRecord, step: "undefined_step" });
    assert.equal(unknownStep.state, "unknown");

    const missing = await verify({ ...caseRecord, subjectId: "missing" });
    assert.equal(missing.state, "unknown");
  });
});

describe("feedback loop background check", () => {
  it("replays one failed attempt twice and one successful attempt: one case, zero emails, next check time", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    store.seedEvents([...failedExportEvents(), ...successfulAttemptEvents()]);

    const mailbox = createMemoryMailbox();
    const verifier = async () => ({ state: "not_finished" as const, observedAt: at(4) });
    const allowedRecipients = new Set([OWNER_EMAIL]);
    const analyticsSource = {
      async fetchEvents() {
        // Analytics catches up late with the same events already stored by the app.
        return [...failedExportEvents(), ...successfulAttemptEvents()].map((event) => ({ ...event, source: "posthog" }));
      },
    };

    const first = await runFeedbackLoopCheck({
      store,
      analyticsSource,
      verifier,
      mailbox,
      allowedRecipients,
      mode: "test",
      clock: () => at(5),
    });
    assert.equal(first.ok, true);
    assert.equal(first.mode, "test");
    assert.equal(first.eventsInserted, 0);
    assert.equal(first.duplicatesIgnored, 4); // late analytics duplicates ignored
    assert.equal(first.newCases, 1);
    assert.equal(first.mergedCases, 0);
    assert.equal(first.wouldEmail, 1);
    assert.equal(first.emailsSent, 0);
    assert.equal(first.oneCase?.attemptId, "attempt-export");
    assert.equal(first.oneCase?.reason, "failed_result");
    assert.equal(first.oneCase?.stage, "FLAGGED");
    assert.equal(first.oneCase?.expectedCount, 842);
    assert.equal(first.oneCase?.actualCount, 500);
    assert.equal(first.oneCase?.nextAction, "would_email_in_live_mode");
    assert.equal(first.nextCheckAt, at(15).toISOString());
    assert.equal(first.alerts.length, 0);

    const dumpAfterFirst = store.dump();
    assert.equal(dumpAfterFirst.cases.length, 1);
    assert.equal(dumpAfterFirst.cases[0].attemptId, "attempt-export");
    assert.equal(dumpAfterFirst.emails.length, 0);
    assert.notEqual(dumpAfterFirst.cases[0].attemptId, "attempt-apply");

    // Second replay: analytics is empty/late, so the check reads events directly
    // from the app store; the same attempt must merge into the same case.
    const second = await runFeedbackLoopCheck({
      store,
      analyticsSource: {
        async fetchEvents() {
          return [];
        },
      },
      verifier,
      mailbox,
      allowedRecipients,
      mode: "test",
      clock: () => at(15),
    });
    assert.equal(second.ok, true);
    assert.equal(second.newCases, 0);
    assert.equal(second.mergedCases, 1);
    assert.equal(second.wouldEmail, 1);
    assert.equal(second.emailsSent, 0);
    assert.equal(second.oneCase?.id, first.oneCase?.id);
    assert.equal(second.nextCheckAt, at(25).toISOString());
    assert.equal(store.dump().cases.length, 1);
    assert.equal(mailbox.sendCalls, 0);
    assert.equal(second.sent, 0);
    assert.equal(second.skipped, 0);
    assert.equal(second.held, 0);
    assert.equal(second.elapsedMinutes, 10);

    const status = await getFeedbackLoopStatus({ store, mode: "test", now: at(15) });
    assert.equal(status.mode, "test");
    assert.equal(status.emailsSent, 0);
    assert.equal(status.counts.FLAGGED, 1);
    assert.equal(status.counts.CLOSED, 0);
    assert.equal(status.oneCase?.attemptId, "attempt-export");
    assert.equal(status.state.nextCheckAt, at(25).toISOString());
    assert.equal(status.state.overdue, false);
    assert.equal(status.elapsedMinutes, 0);
    assert.equal(status.sent, 0);
    assert.equal(status.skipped, 0);
    assert.equal(status.held, 0);
    assert.equal(status.approval.approved, false);
  });

  it("holds uncertain identity matches before verification and never drafts", async () => {
    const store = createInMemoryFeedbackLoopStore(); // empty directory
    store.seedEvents(failedExportEvents());
    let verifierCalled = false;
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      verifier: async () => {
        verifierCalled = true;
        return { state: "not_finished", observedAt: at(4) };
      },
    });
    assert.equal(summary.newCases, 1);
    assert.equal(summary.oneCase?.identityStatus, "unmatched");
    assert.equal(summary.oneCase?.holdReason, "identity_unmatched");
    assert.equal(verifierCalled, false);
    assert.equal(summary.emailsSent, 0);
    assert.equal(summary.heldCases, 1);
  });

  it("holds stale verification instead of drafting", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(1) }), // older than last signal at t+2
      mailbox,
    });
    assert.equal(summary.oneCase?.stage, "FLAGGED");
    assert.equal(summary.oneCase?.holdReason, "stale_verification");
    assert.equal(summary.heldCases, 1);
    assert.equal(summary.emailsSent, 0);
    assert.equal(mailbox.sendCalls, 0);
    assert.equal(store.dump().emails.length, 0);
  });

  it("closes a case as a skip with reason when the app already shows it finished", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    store.seedEvents(failedExportEvents());
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "test",
      clock: () => at(5),
      verifier: async () => ({ state: "finished", observedAt: at(4) }),
    });
    assert.equal(summary.closedSkips, 1);
    assert.equal(summary.oneCase, null);
    const record = store.dump().cases[0];
    assert.equal(record.stage, "CLOSED");
    assert.equal(record.closeReason, "already_finished");
    const transitions = await store.listTransitions(record.id);
    assert.equal(transitions.at(-1)?.fromStage, "FLAGGED");
    assert.equal(transitions.at(-1)?.toStage, "CLOSED");
    assert.equal(transitions.at(-1)?.reason, "already_finished");
  });

  it("live mode sends only to allowlisted verified recipients, verifies copy and thread, saves IDs, and advances to emailed", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
      mailbox,
    });
    assert.equal(summary.emailsSent, 1);
    assert.equal(summary.sent, 1);
    assert.equal(summary.oneCase?.stage, "EMAILED");
    assert.equal(summary.oneCase?.nextAction, "await_correction");
    assert.equal(mailbox.sendCalls, 1);
    assert.equal(mailbox.sent.length, 1);

    const sent = mailbox.sent[0];
    assert.equal(sent.to, OWNER_EMAIL);
    assert.equal(sent.subject, "About your Export");
    assert.deepEqual(sent.body.split("\n"), [
      "I saw your Export stop at 500 of 842.",
      "My guess is you needed Excel instead of a CSV.",
      "Dominion",
    ]);
    assert.equal(sent.body.includes("?"), false);
    assert.equal(sent.rfcMessageId, deterministicRfcMessageId(summary.oneCase!.id));

    const record = store.dump().cases[0];
    assert.equal(record.stage, "EMAILED");
    assert.ok(record.emailedAt);
    assert.equal(record.mailbox, "gmail");
    assert.equal(record.messageId, sent.messageId);
    assert.equal(record.threadId, sent.threadId);
    assert.ok(record.threadVerifiedAt);
    const transitions = await store.listTransitions(record.id);
    assert.equal(transitions.at(-1)?.toStage, "EMAILED");
    assert.equal(transitions.at(-1)?.reason, "wrong_guess_sent");
    const emailRow = store.dump().emails[0];
    assert.equal(emailRow.status, "sent");
    assert.equal(emailRow.mailbox, "gmail");
    assert.equal(emailRow.messageId, sent.messageId);
    assert.equal(emailRow.threadId, sent.threadId);
    assert.equal(emailRow.rfcMessageId, sent.rfcMessageId);

    // Reply thread verification: thread is readable; a reply shows up in it.
    const threadBefore = await mailbox.checkThread(sent.threadId, sent.messageId);
    assert.equal(threadBefore.readable, true);
    assert.equal(threadBefore.replyFound, false);
    const reply = mailbox.deliverReply(sent.threadId, { from: OWNER_EMAIL, body: "Actually it was the date filter." });
    const threadAfter = await mailbox.checkThread(sent.threadId, sent.messageId);
    assert.equal(threadAfter.replyFound, true);
    assert.equal(threadAfter.replyMessageId, reply.messageId);

    const status = await getFeedbackLoopStatus({ store, mode: "live", now: at(5) });
    assert.equal(status.sent, 1);
    assert.equal(status.elapsedMinutes, 0);
    assert.equal(status.approval.approved, true);
    assert.equal(status.approval.approvedBy, "Dominion");
  });

  it("holds a verified recipient who is not on the allowlist", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set(["someone-else@example.com"]),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
      mailbox,
    });
    assert.equal(summary.oneCase?.stage, "FLAGGED");
    assert.equal(summary.oneCase?.holdReason, "recipient_not_allowed");
    assert.equal(mailbox.sendCalls, 0);
    assert.equal(summary.emailsSent, 0);
    assert.equal(summary.held, 1);
    assert.equal(summary.sent, 0);
  });

  it("holds live sends until the single approval is recorded", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    const deps = {
      store,
      mode: "live" as const,
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished" as const, observedAt: at(4) }),
      mailbox,
    };
    const before = await runFeedbackLoopCheck({ ...deps, clock: () => at(5) });
    assert.equal(before.sent, 0);
    assert.equal(before.held, 1);
    assert.equal(before.oneCase?.holdReason, "awaiting_approval");
    assert.equal(before.emailsSent, 0);
    assert.equal(mailbox.sendCalls, 0);

    await approveFeedbackLoop(store, "Dominion", at(6));
    const after = await runFeedbackLoopCheck({ ...deps, clock: () => at(7) });
    assert.equal(after.sent, 1);
    assert.equal(after.oneCase?.stage, "EMAILED");
    assert.equal(mailbox.sendCalls, 1);
    assert.equal(store.dump().state?.approvedBy, "Dominion");
  });

  it("closes unsent cases older than one hour as send_window_expired", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    // Flag at t+5 in test mode (no email), then run live 61 minutes later.
    await runFeedbackLoopCheck({
      store,
      mode: "test",
      clock: () => at(5),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
    });
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(66),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(65) }),
      mailbox,
    });
    assert.equal(summary.sent, 0);
    assert.equal(summary.skipped, 1);
    assert.equal(mailbox.sendCalls, 0);
    const record = store.dump().cases[0];
    assert.equal(record.stage, "CLOSED");
    assert.equal(record.closeReason, "send_window_expired");
  });

  it("holds an opted-out recipient immediately before sending", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    await optOutFeedbackLoop(store, OWNER_EMAIL, "asked to stop");
    const mailbox = createMemoryMailbox();
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
      mailbox,
    });
    assert.equal(summary.oneCase?.holdReason, "opted_out");
    assert.equal(summary.held, 1);
    assert.equal(summary.sent, 0);
    assert.equal(mailbox.sendCalls, 0);
  });

  it("discards the draft after a late success in the pre-send recheck", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    let verifyCalls = 0;
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      mailbox,
      verifier: async () => {
        verifyCalls++;
        // First verify (before drafting) not finished; second (immediately
        // before send) shows the user finished in the app.
        return verifyCalls === 1
          ? { state: "not_finished", observedAt: at(4) }
          : { state: "finished", observedAt: at(4.5) };
      },
    });
    assert.equal(verifyCalls, 2);
    assert.equal(summary.sent, 0);
    assert.equal(summary.skipped, 1);
    assert.equal(mailbox.sendCalls, 0);
    assert.equal(store.dump().emails.length, 0);
    const record = store.dump().cases[0];
    assert.equal(record.stage, "CLOSED");
    assert.equal(record.closeReason, "already_finished");
  });

  it("keeps one message per user per open problem", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents([
      ...failedExportEvents(),
      evt({
        eventId: "evt-export2-start",
        step: "export_download",
        attemptId: "attempt-export-2",
        kind: "START",
        occurredAt: at(1),
      }),
      evt({
        eventId: "evt-export2-finish",
        step: "export_download",
        attemptId: "attempt-export-2",
        kind: "FINISH",
        occurredAt: at(2),
        success: true,
        expectedCount: 842,
        actualCount: 10,
      }),
    ]);
    const mailbox = createMemoryMailbox();
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
      mailbox,
    });
    assert.equal(summary.newCases, 2);
    assert.equal(summary.sent, 1);
    assert.equal(summary.held, 1);
    assert.equal(mailbox.sendCalls, 1);
    const held = store.dump().cases.find((c) => c.stage === "FLAGGED");
    assert.equal(held?.holdReason, "already_contacted_open_problem");
  });

  it("checks Sent before retrying an uncertain send and never duplicates the message", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    const mailbox = createMemoryMailbox();
    mailbox.failNextSendAfterStore(); // message accepted, client sees a timeout
    const first = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
      mailbox,
    });
    assert.equal(mailbox.sendCalls, 1);
    assert.equal(mailbox.sent.length, 1);
    assert.equal(first.sent, 1, "the message found in Sent is adopted instead of resent");
    assert.equal(first.emailsSent, 1);
    const record = store.dump().cases[0];
    assert.equal(record.stage, "EMAILED");
    assert.equal(record.messageId, mailbox.sent[0].messageId);
    const transitions = await store.listTransitions(record.id);
    assert.equal(transitions.at(-1)?.reason, "recovered_from_sent");

    const second = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(15),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(14) }),
      mailbox,
    });
    assert.equal(second.ok, true);
    assert.equal(mailbox.sendCalls, 1);
    assert.equal(mailbox.sent.length, 1);
    assert.equal(second.sent, 0);
    assert.equal(second.emailsSent, 1);
    assert.equal(second.elapsedMinutes, 10);
  });

  it("holds a sent message whose copy or thread cannot be verified without sending again", async () => {
    const store = createInMemoryFeedbackLoopStore({
      users: [{ id: "user-1", authSubject: SIGNED_IN_ID, email: OWNER_EMAIL }],
    });
    await approveFeedbackLoop(store, "Dominion", at(1));
    store.seedEvents(failedExportEvents());
    const base = createMemoryMailbox();
    const tamperingMailbox: FeedbackMailbox = {
      name: base.name,
      sendMessage: (input) => base.sendMessage(input),
      findSentByRfcMessageId: (id) => base.findSentByRfcMessageId(id),
      getSentMessage: async (id) => {
        const copy = await base.getSentMessage(id);
        return copy ? { ...copy, body: `${copy.body}\nP.S. extra line` } : null;
      },
      checkThread: (threadId, sentId) => base.checkThread(threadId, sentId),
    };
    const first = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(5),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(4) }),
      mailbox: tamperingMailbox,
    });
    assert.equal(first.sent, 0);
    assert.equal(first.held, 1);
    assert.equal(first.oneCase?.stage, "FLAGGED");
    assert.equal(first.oneCase?.holdReason, "sent_copy_unverified");
    assert.equal(base.sent.length, 1);
    const record = store.dump().cases[0];
    assert.equal(record.messageId, base.sent[0].messageId);
    assert.equal(record.threadId, base.sent[0].threadId);
    assert.equal(store.dump().emails[0].error, "sent_copy_unverified");

    const second = await runFeedbackLoopCheck({
      store,
      mode: "live",
      clock: () => at(15),
      allowedRecipients: new Set([OWNER_EMAIL]),
      verifier: async () => ({ state: "not_finished", observedAt: at(14) }),
      mailbox: tamperingMailbox,
    });
    assert.equal(second.sent, 0);
    assert.equal(base.sendCalls, 1, "Sent lookup must prevent a duplicate send");
  });

  it("records check failure alerts, sanitizes errors, and increments consecutive failures", async () => {
    const store = createInMemoryFeedbackLoopStore();
    const failing = Object.assign(store, {
      async listEvents(): Promise<never> {
        throw new Error("connect failed postgresql://user:secret@db.example.com/prod");
      },
    });
    const notified: string[] = [];
    const summary = await runFeedbackLoopCheck({
      store: failing,
      mode: "test",
      clock: () => at(5),
      alertNotifier: async (alert) => {
        notified.push(alert.kind);
      },
    });
    assert.equal(summary.ok, false);
    assert.match(summary.error ?? "", /redacted-connection-string/);
    assert.doesNotMatch(summary.error ?? "", /secret/);
    const state = store.dump().state;
    assert.equal(state?.lastStatus, "failed");
    assert.equal(state?.consecutiveFailures, 1);
    assert.equal(state?.nextCheckAt?.getTime(), at(15).getTime());
    assert.equal(store.dump().alerts[0].kind, "check_failed");
    assert.deepEqual(notified, ["check_failed"]);
    assert.equal(sanitizeError(new Error("Bearer abc123")), "Error: [redacted-token]");
  });

  it("alerts when a scheduled check falls behind", async () => {
    const store = createInMemoryFeedbackLoopStore();
    const notified: string[] = [];
    await runFeedbackLoopCheck({ store, mode: "test", clock: () => at(0) });
    const summary = await runFeedbackLoopCheck({
      store,
      mode: "test",
      clock: () => at(15), // 5 minutes past the stored nextCheckAt (at+10) and past the 2-minute grace
      alertNotifier: async (alert) => {
        notified.push(alert.kind);
      },
    });
    assert.equal(summary.ok, true);
    assert.equal(summary.alerts[0]?.kind, "check_behind");
    assert.deepEqual(notified, ["check_behind"]);
    assert.equal(store.dump().alerts[0]?.kind, "check_behind");
    assert.equal(summary.nextCheckAt, at(25).toISOString());
  });

  it("scheduler tick runs only when due and runs an initial check", async () => {
    let now = at(0);
    let runCalls = 0;
    let nextCheckAt: Date | null = null;
    const scheduler = startFeedbackLoopScheduler({
      getNextCheckAt: async () => nextCheckAt,
      runCheck: async () => {
        runCalls++;
        nextCheckAt = new Date(now.getTime() + FEEDBACK_LOOP_DEFAULTS.checkIntervalMs);
        return {
          ok: true,
          mode: "test",
          checkedAt: now.toISOString(),
          nextCheckAt: nextCheckAt.toISOString(),
          eventsInserted: 0,
          duplicatesIgnored: 0,
          newCases: 0,
          mergedCases: 0,
          pendingStarts: 0,
          heldCases: 0,
          closedSkips: 0,
          wouldEmail: 0,
          emailsSent: 0,
          sent: 0,
          skipped: 0,
          held: 0,
          elapsedMinutes: 0,
          releaseProof: 0,
          affected: 0,
          notified: 0,
          reopened: 0,
          drafts: 0,
          alerts: [],
          oneCase: null,
        };
      },
      clock: () => now,
      tickMs: 60 * 60 * 1000,
      logger: { info: () => {}, error: () => {} },
    });
    await scheduler.tick();
    assert.equal(runCalls, 1);
    now = at(5);
    assert.equal(await scheduler.tick(), null); // not due yet
    assert.equal(runCalls, 1);
    now = at(10);
    await scheduler.tick();
    assert.equal(runCalls, 2);
    await scheduler.stop();
  });
});

describe("feedback loop PostHog source", () => {
  it("normalizes PostHog properties and preserves the shared eventId join key", () => {
    const event = normalizePostHogProperties(
      {
        feedback_event_id: "evt-123",
        step: "export_download",
        attempt_id: "attempt-1",
        kind: "finish",
        occurred_at: at(0).toISOString(),
        app_version: "2026.12.26",
        success: "true",
        expected_count: "842",
        actual_count: 500,
        subject_id: "export-1",
      },
      { distinctId: SIGNED_IN_ID },
    );
    assert.ok(event);
    assert.equal(event.eventId, "evt-123");
    assert.equal(event.signedInId, SIGNED_IN_ID);
    assert.equal(event.kind, "FINISH");
    assert.equal(event.success, true);
    assert.equal(event.expectedCount, 842);
    assert.equal(event.actualCount, 500);
    assert.equal(event.source, "posthog");

    assert.equal(normalizePostHogProperties({ step: "save_job" }, { distinctId: SIGNED_IN_ID }), null);
  });

  it("queries HogQL and maps rows to canonical events", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const source = createPostHogEventSource({
      apiKey: "ph_test_key",
      projectId: "42",
      host: "https://eu.posthog.com",
      fetcher: (async (url: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(url);
        seenInit = init;
        return new Response(
          JSON.stringify({
            results: [
              [
                "uuid-1",
                SIGNED_IN_ID,
                at(0).toISOString(),
                {
                  feedback_event_id: "evt-1",
                  step: "apply_job",
                  attempt_id: "attempt-1",
                  kind: "START",
                  occurred_at: at(0).toISOString(),
                },
              ],
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch,
    });
    const events = await source.fetchEvents(at(-60));
    assert.equal(seenUrl, "https://eu.posthog.com/api/projects/42/query/");
    assert.equal((seenInit?.headers as Record<string, string>).Authorization, "Bearer ph_test_key");
    assert.match(String(seenInit?.body), /HogQLQuery/);
    assert.equal(events.length, 1);
    assert.equal(events[0].eventId, "evt-1");
  });
});

describe("feedback-guess skill draft", () => {
  it("builds exactly three short lines from app-observed facts and one fallible guess, signed Dominion", () => {
    const draft = buildWrongGuessEmail({
      step: "export_download",
      reason: "failed_result",
      expectedCount: 842,
      actualCount: 500,
      signedInId: SIGNED_IN_ID,
    });
    assert.deepEqual(draft.lines, [
      "I saw your Export stop at 500 of 842.",
      "My guess is you needed Excel instead of a CSV.",
      FEEDBACK_GUESS_SIGN_OFF,
    ]);
    assert.equal(draft.lines[2], "Dominion");
    assert.equal(draft.text.split("\n").length, 3);
    assert.equal(draft.text.includes("?"), false);
    assert.deepEqual(validateFeedbackGuessDraft(draft, { signedInId: SIGNED_IN_ID }), []);
  });

  it("covers burst/stall signals without questions, survey wording, sensitive data, or fixes", () => {
    for (const reason of ["click_burst", "error_burst", "cancel_burst", "started_no_finish"] as const) {
      const draft = buildWrongGuessEmail({
        step: "export_download",
        reason,
        expectedCount: null,
        actualCount: null,
        signedInId: SIGNED_IN_ID,
      });
      assert.equal(draft.lines.length, 3);
      assert.equal(draft.lines[2], "Dominion");
      assert.equal(draft.text.includes("?"), false);
      assert.equal(draft.text.includes(SIGNED_IN_ID), false);
      assert.equal(draft.lines.every((line) => line.length <= 110), true);
    }
  });

  it("rejects drafts with questions, surveys, sensitive details, fixes, or wrong sign-off", () => {
    const bad = (text: string) => validateFeedbackGuessDraft({ lines: text.split("\n") as [string, string, string], text });
    assert.ok(bad("I saw your Export stop.\nMy guess is X.\nDominion\n").length > 0);
    assert.ok(bad("Did you need help?\nMy guess is X.\nDominion").length > 0);
    assert.ok(bad("I saw your Export stop.\nMy guess is X.\nPlease rate this survey.\nDominion").length > 0);
    assert.ok(bad("I saw your Export stop.\nMy guess is X.\nWe will fix it.\nDominion").length > 0);
    assert.ok(bad("I saw your Export stop.\nContact you@example.com.\nMy guess is X.").length > 0);
    assert.ok(bad("I saw your Export stop.\nMy guess is X.\nSam").length > 0);
  });
});

describe("feedback loop Gmail mailbox", () => {
  it("refreshes a token, sends with the deterministic Message-ID, reads Sent copy, and checks the thread", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const href = String(url);
      calls.push({ url: href, init });
      if (href === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "tok_123", expires_in: 3600 }), { status: 200 });
      }
      if (href.endsWith("/users/me/messages/send")) {
        const body = JSON.parse(String(init?.body)) as { raw: string };
        const raw = Buffer.from(body.raw, "base64url").toString("utf8");
        assert.match(raw, /Message-ID: <feedback-loop-case-1@huntdeck\.app>/);
        assert.match(raw, /To: owner@example\.com/);
        assert.match(raw, /Subject: About your Export/);
        return new Response(JSON.stringify({ id: "gmail-msg-1", threadId: "gmail-thread-1" }), { status: 200 });
      }
      if (href.includes("/users/me/messages?q=")) {
        assert.match(decodeURIComponent(href), /in:sent rfc822msgid:<feedback-loop-case-1@huntdeck\.app>/);
        return new Response(JSON.stringify({ messages: [{ id: "gmail-msg-1", threadId: "gmail-thread-1" }] }), { status: 200 });
      }
      if (href.includes("/users/me/messages/gmail-msg-1")) {
        const text = Buffer.from("I saw your Export stop at 500 of 842.\nMy guess is you needed Excel instead of a CSV.\nDominion", "utf8").toString("base64url");
        return new Response(
          JSON.stringify({
            id: "gmail-msg-1",
            threadId: "gmail-thread-1",
            payload: {
              headers: [
                { name: "To", value: "owner@example.com" },
                { name: "Subject", value: "About your Export" },
              ],
              parts: [{ mimeType: "text/plain", body: { data: text } }],
            },
          }),
          { status: 200 },
        );
      }
      if (href.includes("/users/me/threads/gmail-thread-1")) {
        return new Response(
          JSON.stringify({
            id: "gmail-thread-1",
            messages: [{ id: "gmail-msg-1" }, { id: "reply-1" }],
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const mailbox = createGmailMailbox({
      clientId: "cid",
      clientSecret: "csecret",
      refreshToken: "rtoken",
      userEmail: "alerts@huntdeck.app",
      fetcher,
    });
    const sent = await mailbox.sendMessage({
      to: "owner@example.com",
      subject: "About your Export",
      body: "I saw your Export stop at 500 of 842.\nMy guess is you needed Excel instead of a CSV.\nDominion",
      rfcMessageId: deterministicRfcMessageId("case-1"),
    });
    assert.deepEqual(sent, { mailbox: "gmail", messageId: "gmail-msg-1", threadId: "gmail-thread-1" });

    const found = await mailbox.findSentByRfcMessageId(deterministicRfcMessageId("case-1"));
    assert.equal(found?.messageId, "gmail-msg-1");

    const copy = await mailbox.getSentMessage("gmail-msg-1");
    assert.ok(copy);
    assert.equal(sentCopyMatches(copy, {
      to: "owner@example.com",
      subject: "About your Export",
      body: "I saw your Export stop at 500 of 842.\nMy guess is you needed Excel instead of a CSV.\nDominion",
    }), true);

    const thread = await mailbox.checkThread("gmail-thread-1", "gmail-msg-1");
    assert.equal(thread.readable, true);
    assert.equal(thread.replyFound, true);
    assert.equal(thread.replyMessageId, "reply-1");

    // Token refresh happened once and was cached for all Gmail API calls.
    const tokenCalls = calls.filter((call) => call.url === "https://oauth2.googleapis.com/token");
    assert.equal(tokenCalls.length, 1);
    const apiCalls = calls.filter((call) => call.url.includes("gmail.googleapis.com"));
    assert.equal(apiCalls.every((call) => (call.init?.headers as Record<string, string>)?.Authorization === "Bearer tok_123"), true);
  });

  it("returns null when Gmail credentials are absent", async () => {
    const { createGmailMailboxFromEnv } = await import("../../src/services/feedbackLoop/mailbox");
    assert.equal(createGmailMailboxFromEnv({}), null);
  });
});

describe("feedback loop status/cron routes", () => {
  it("rejects unauthenticated status and unauthorized cron requests", async () => {
    const { GET: getStatus } = await import("../../src/app/api/feedback-loop/status/route");
    const statusResponse = await getStatus();
    assert.equal(statusResponse.status, 401);
    assert.equal(statusResponse.headers.get("cache-control"), "no-store");

    const { POST: runCron } = await import("../../src/app/api/feedback-loop/cron/route");
    const request = new Request("https://huntdeck.app/api/feedback-loop/cron", { method: "POST" });
    const cronResponse = await runCron(request);
    assert.equal(cronResponse.status, 403);
  });
});
