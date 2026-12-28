import {
  FEEDBACK_LOOP_DEFAULTS,
  detectStuckSignals,
} from "./rules";
import {
  resolveAllowedRecipients,
  resolveCheckIntervalMs,
  resolveFeedbackLoopMode,
  resolveLookbackMs,
  resolveNormalPauseMs,
  resolveSendWindowMs,
} from "./config";
import { buildWrongGuessEmail } from "./draft";
import { createAppEventSource, type FeedbackEventSource } from "./eventSources";
import { resolveVerifiedIdentity } from "./identity";
import { deterministicRfcMessageId, sentCopyMatches, type FeedbackMailbox } from "./mailbox";
import { runFeedbackRecheck } from "./recheck";
import { createGitHubReleaseLookupFromEnv, type ReleaseLookup } from "./releaseLookup";
import { assertStageTransition, normalizeCloseReason } from "./stateMachine";
import type { FeedbackLoopStore } from "./store";
import type {
  CaseView,
  CheckSummary,
  FeedbackEventInput,
  FeedbackLoopCaseRecord,
  FeedbackLoopMode,
  FeedbackLoopStage,
  SignalReason,
  VerificationResult,
} from "./types";
import { OPEN_FEEDBACK_LOOP_STAGES } from "./types";
import { evaluateVerification } from "./verification";

export type CaseVerifier = (caseRecord: FeedbackLoopCaseRecord) => Promise<VerificationResult>;

export interface FeedbackLoopAlert {
  kind: "check_failed" | "check_behind";
  message: string;
  createdAt: Date;
}

export interface RunFeedbackLoopCheckDeps {
  store: FeedbackLoopStore;
  appSource?: FeedbackEventSource;
  analyticsSource?: FeedbackEventSource | null;
  verifier?: CaseVerifier;
  mailbox?: FeedbackMailbox | null;
  releaseLookup?: ReleaseLookup;
  alertNotifier?: (alert: FeedbackLoopAlert) => Promise<void>;
  mode?: FeedbackLoopMode;
  clock?: () => Date;
  normalPauseMs?: number;
  checkIntervalMs?: number;
  sendWindowMs?: number;
  behindGraceMs?: number;
  lookbackMs?: number;
  allowedRecipients?: Set<string>;
  env?: Record<string, string | undefined>;
}

const MAX_VERIFY_PER_RUN = 50;
const MAX_ERROR_LENGTH = 240;

export function sanitizeError(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return raw
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted-connection-string]")
    .replace(/Bearer\s+\S+/gi, "[redacted-token]")
    .slice(0, MAX_ERROR_LENGTH);
}

const REASON_RANK: Record<SignalReason, number> = {
  failed_result: 5,
  error_burst: 4,
  cancel_burst: 3,
  click_burst: 2,
  started_no_finish: 1,
};

function pickReason(current: SignalReason, incoming: SignalReason): SignalReason {
  return REASON_RANK[incoming] > REASON_RANK[current] ? incoming : current;
}

function pickOneCase(records: FeedbackLoopCaseRecord[], mode: FeedbackLoopMode): CaseView | null {
  if (records.length === 0) return null;
  return toCaseView(records[0], mode);
}

export function toCaseView(record: FeedbackLoopCaseRecord, mode: FeedbackLoopMode): CaseView {
  let nextAction: string;
  if (record.stage === "CLOSED") {
    nextAction = "none";
  } else if (record.holdReason) {
    nextAction = `held:${record.holdReason}`;
  } else if (record.stage === "FLAGGED") {
    nextAction = mode === "live" ? "draft_and_send" : "would_email_in_live_mode";
  } else if (record.stage === "EMAILED") {
    nextAction = "await_correction";
  } else if (record.stage === "CORRECTED") {
    nextAction = "propose_fix";
  } else if (record.stage === "FIX_PROPOSED") {
    nextAction = "await_release";
  } else if (record.stage === "RELEASED") {
    nextAction = "notify_user";
  } else {
    nextAction = "close_case";
  }
  return {
    id: record.id,
    stage: record.stage,
    holdReason: record.holdReason,
    reason: record.reason,
    step: record.step,
    attemptId: record.attemptId,
    signedInId: record.signedInId,
    verifiedEmail: record.verifiedEmail,
    identityStatus: record.identityStatus,
    expectedResult: record.expectedResult,
    actualResult: record.actualResult,
    expectedCount: record.expectedCount,
    actualCount: record.actualCount,
    appVersion: record.appVersion,
    evidenceCount: record.evidenceCount,
    firstSignalAt: record.firstSignalAt.toISOString(),
    lastSignalAt: record.lastSignalAt.toISOString(),
    flaggedAt: record.flaggedAt.toISOString(),
    nextAction,
  };
}

async function notifyAlert(
  notifier: RunFeedbackLoopCheckDeps["alertNotifier"],
  alert: FeedbackLoopAlert,
): Promise<void> {
  if (!notifier) return;
  try {
    await notifier(alert);
  } catch {
    // Alert delivery is best-effort; the alert row is still stored in the DB.
  }
}

async function currentOneCase(store: FeedbackLoopStore, mode: FeedbackLoopMode): Promise<CaseView | null> {
  const open = await store.listCases({ stages: OPEN_FEEDBACK_LOOP_STAGES, limit: 1 });
  return pickOneCase(open, mode);
}

function baseSummary(
  mode: FeedbackLoopMode,
  now: Date,
  nextCheckAt: Date,
  elapsedMinutes: number,
): CheckSummary {
  return {
    ok: true,
    mode,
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
    elapsedMinutes,
    releaseProof: 0,
    affected: 0,
    notified: 0,
    reopened: 0,
    drafts: 0,
    alerts: [],
    oneCase: null,
  };
}

/**
 * One background check (runs every 10 minutes on the always-on worker):
 * 1. Pull events from analytics; if analytics is missing/late, read the same
 *    events directly from the app database (dedupe by eventId).
 * 2. Flag stuck signals, merging by (signedInId, step, attemptId).
 * 3. Resolve identity to a verified directory email; hold uncertain matches.
 * 4. Verify the current result in the app; hold stale data; close finished cases.
 * 5. Test mode: count would-email drafts, send nothing.
 *    Live mode: requires recorded approval, allowlist + opt-out permission,
 *    60-minute send window, one message per user per open problem, and Sent
 *    folder check before retry. Immediately before sending: recheck identity,
 *    contact permission, opt-out, completion and prior sends; draft is
 *    discarded on late success. After send: verify the sent copy and thread,
 *    then save mailbox/message/thread IDs on the case.
 * 6. Persist heartbeat + next check time; alert on failure/behind.
 */
export async function runFeedbackLoopCheck(deps: RunFeedbackLoopCheckDeps): Promise<CheckSummary> {
  const clock = deps.clock ?? (() => new Date());
  const now = clock();
  const env = deps.env ?? process.env;
  const mode = resolveFeedbackLoopMode(deps.mode, env);
  const normalPauseMs = deps.normalPauseMs ?? resolveNormalPauseMs(env);
  const checkIntervalMs = deps.checkIntervalMs ?? resolveCheckIntervalMs(env);
  const sendWindowMs = deps.sendWindowMs ?? resolveSendWindowMs(env);
  const behindGraceMs = deps.behindGraceMs ?? FEEDBACK_LOOP_DEFAULTS.behindGraceMs;
  const lookbackMs = deps.lookbackMs ?? resolveLookbackMs(env);
  const allowedRecipients = deps.allowedRecipients ?? resolveAllowedRecipients(env);
  const nextCheckAt = new Date(now.getTime() + checkIntervalMs);
  const appSource = deps.appSource ?? createAppEventSource(deps.store);

  let previous: Awaited<ReturnType<FeedbackLoopStore["getState"]>> = null;
  const alerts: Array<{ kind: string; message: string }> = [];
  let stateWritten = false;
  let elapsedMinutes = 0;

  const recordCheckAlert = async (alert: FeedbackLoopAlert) => {
    alerts.push({ kind: alert.kind, message: alert.message });
    try {
      await deps.store.recordAlert({ kind: alert.kind, message: alert.message, createdAt: alert.createdAt });
    } catch {
      // Keep going; the returned summary still carries the alert.
    }
    await notifyAlert(deps.alertNotifier, alert);
  };

  try {
    previous = await deps.store.getState();
    elapsedMinutes = previous?.lastCheckAt
      ? Math.max(0, Math.round((now.getTime() - previous.lastCheckAt.getTime()) / 60000))
      : 0;
    const summary = baseSummary(mode, now, nextCheckAt, elapsedMinutes);

    // 0. "Falls behind": the previous heartbeat's nextCheckAt is overdue.
    const previousNext = previous?.nextCheckAt ?? null;
    if (previousNext && now.getTime() > previousNext.getTime() + behindGraceMs) {
      const lateMinutes = Math.max(1, Math.round((now.getTime() - previousNext.getTime()) / 60000));
      await recordCheckAlert({
        kind: "check_behind",
        message: `Feedback loop check was due ${previousNext.toISOString()} and ran ${lateMinutes} minute(s) late.`,
        createdAt: now,
      });
    }

    // 1. Events: analytics first, direct app read when analytics is absent or late.
    const since = previous?.watermark
      ? new Date(previous.watermark.getTime() - 60_000)
      : new Date(now.getTime() - lookbackMs);

    let analyticsEvents: FeedbackEventInput[] = [];
    if (deps.analyticsSource) {
      try {
        analyticsEvents = await deps.analyticsSource.fetchEvents(since);
      } catch {
        analyticsEvents = [];
      }
    }

    const latestAppEventAt = await deps.store.latestEventOccurredAt();
    const latestAnalyticsEventAt = analyticsEvents.reduce<Date | null>(
      (latest, event) => (!latest || event.occurredAt.getTime() > latest.getTime() ? event.occurredAt : latest),
      null,
    );
    const analyticsLate =
      !deps.analyticsSource ||
      !latestAnalyticsEventAt ||
      (latestAppEventAt !== null && latestAnalyticsEventAt.getTime() < latestAppEventAt.getTime());

    if (analyticsEvents.length > 0) {
      // Late analytics rows use the same eventId join key, so anything the app
      // already recorded is ignored as a duplicate when analytics catches up.
      const inserted = await deps.store.insertEvents(analyticsEvents);
      summary.eventsInserted = inserted.inserted;
      summary.duplicatesIgnored = inserted.duplicates;
    }

    // 2. Detection: when analytics is late/absent, read the same events directly
    // from the app store; otherwise read the canonical merged table.
    const lookbackSince = new Date(now.getTime() - lookbackMs);
    const events = analyticsLate
      ? await appSource.fetchEvents(lookbackSince)
      : await deps.store.listEvents({ since: lookbackSince, limit: 20000 });
    const detection = detectStuckSignals(events, { now, normalPauseMs });
    summary.pendingStarts = detection.pendingStarts.length;

    const directory = {
      findVerifiedUserBySignedInId: (signedInId: string) =>
        deps.store.findVerifiedUserBySignedInId(signedInId),
    };

    for (const signal of detection.flagged) {
      const key = {
        signedInId: signal.signedInId,
        step: signal.step,
        attemptId: signal.attemptId,
      };
      const existing = await deps.store.getCaseByKey(key);
      if (existing) {
        if (existing.stage === "CLOSED") continue;
        await deps.store.updateCase(existing.id, {
          reason: pickReason(existing.reason, signal.reason),
          // Detection reads all stored events each run, so evidence reflects
          // the merged event set instead of growing on every check.
          evidenceCount: Math.max(existing.evidenceCount, signal.evidenceCount),
          lastSignalAt:
            signal.lastSignalAt.getTime() > existing.lastSignalAt.getTime()
              ? signal.lastSignalAt
              : existing.lastSignalAt,
          expectedResult: signal.expectedResult ?? existing.expectedResult,
          actualResult: signal.actualResult ?? existing.actualResult,
          expectedCount: signal.expectedCount ?? existing.expectedCount,
          actualCount: signal.actualCount ?? existing.actualCount,
          appVersion: signal.appVersion ?? existing.appVersion,
          subjectId: existing.subjectId ?? signal.subjectId,
        });
        summary.mergedCases++;
        continue;
      }

      const identity = await resolveVerifiedIdentity(signal.signedInId, directory);
      const newCase = {
        signedInId: signal.signedInId,
        userId: identity.matched ? identity.userId : null,
        verifiedEmail: identity.matched ? identity.email : null,
        identityStatus: identity.matched ? ("matched" as const) : ("unmatched" as const),
        step: signal.step,
        attemptId: signal.attemptId,
        subjectId: signal.subjectId,
        stage: "FLAGGED" as const,
        holdReason: identity.matched ? null : "identity_unmatched",
        reason: signal.reason,
        expectedResult: signal.expectedResult,
        actualResult: signal.actualResult,
        expectedCount: signal.expectedCount,
        actualCount: signal.actualCount,
        appVersion: signal.appVersion,
        evidenceCount: signal.evidenceCount,
        firstSignalAt: signal.firstSignalAt,
        lastSignalAt: signal.lastSignalAt,
        flaggedAt: now,
        verifiedAt: null,
        verifiedState: null,
      };

      try {
        const created = await deps.store.createCase(newCase);
        await deps.store.addTransition({
          caseId: created.id,
          fromStage: null,
          toStage: "FLAGGED",
          reason: signal.reason,
          actor: "system",
          createdAt: now,
        });
        summary.newCases++;
      } catch (error) {
        // Concurrent check created the same row: merge into it instead.
        const raced = await deps.store.getCaseByKey(key);
        if (!raced) throw error;
        if (raced.stage !== "CLOSED") {
          await deps.store.updateCase(raced.id, {
            evidenceCount: Math.max(raced.evidenceCount, signal.evidenceCount),
            reason: pickReason(raced.reason, signal.reason),
          });
        }
        summary.mergedCases++;
      }
    }

    // 3 + 4. Verify current result before drafting; hold stale/uncertain data.
    const openCases = await deps.store.listCases({ stages: ["FLAGGED"], limit: MAX_VERIFY_PER_RUN });
    const verify =
      deps.verifier ??
      (async (): Promise<VerificationResult> => ({
        state: "unknown",
        observedAt: new Date(0),
        detail: "no_verifier_configured",
      }));
    const verifyNow = async (caseRecord: FeedbackLoopCaseRecord): Promise<VerificationResult> => {
      try {
        return await verify(caseRecord);
      } catch {
        return { state: "unknown", observedAt: new Date(0), detail: "verifier_failed" };
      }
    };
    const approvalAt = previous?.approvalAt ?? null;
    const mailbox = deps.mailbox ?? null;

    const holdCase = async (
      caseRecord: FeedbackLoopCaseRecord,
      holdReason: string,
      patch?: Parameters<FeedbackLoopStore["updateCase"]>[1],
    ) => {
      await deps.store.updateCase(caseRecord.id, { holdReason, ...(patch ?? {}) });
      summary.heldCases++;
      summary.held++;
    };

    const closeCaseSkip = async (
      caseRecord: FeedbackLoopCaseRecord,
      reason: string,
      patch?: Parameters<FeedbackLoopStore["updateCase"]>[1],
    ) => {
      const closeReason = normalizeCloseReason(reason);
      assertStageTransition(caseRecord.stage as FeedbackLoopStage, "CLOSED", { closeReason });
      await deps.store.updateCase(caseRecord.id, {
        stage: "CLOSED",
        holdReason: null,
        closedAt: now,
        closeReason,
        ...(patch ?? {}),
      });
      await deps.store.addTransition({
        caseId: caseRecord.id,
        fromStage: caseRecord.stage as FeedbackLoopStage,
        toStage: "CLOSED",
        reason: closeReason,
        actor: "system",
        createdAt: now,
      });
      summary.closedSkips++;
      summary.skipped++;
    };

    for (const original of openCases) {
      let current = original;

      if (current.identityStatus !== "matched" || !current.userId || !current.verifiedEmail) {
        const identity = await resolveVerifiedIdentity(current.signedInId, directory);
        if (!identity.matched) {
          if (current.holdReason !== "identity_unmatched") {
            await holdCase(current, "identity_unmatched");
          } else {
            summary.heldCases++;
            summary.held++;
          }
          continue;
        }
        current = await deps.store.updateCase(current.id, {
          userId: identity.userId,
          verifiedEmail: identity.email,
          identityStatus: "matched",
        });
      }

      // Live mode only sends within an hour of the case being flagged.
      if (mode === "live" && now.getTime() - current.flaggedAt.getTime() > sendWindowMs) {
        await closeCaseSkip(current, "send_window_expired");
        continue;
      }

      // First verification: before drafting anything.
      const firstResult = await verifyNow(current);
      const firstDecision = evaluateVerification(current, firstResult);

      if (firstDecision.action === "hold") {
        await holdCase(current, firstDecision.holdReason ?? "verification_unavailable", {
          verifiedAt: now,
          verifiedState: "unknown",
        });
        continue;
      }

      if (firstDecision.action === "close") {
        await closeCaseSkip(current, normalizeCloseReason(firstDecision.closeReason), {
          verifiedAt: now,
          verifiedState: "finished",
        });
        continue;
      }

      current = await deps.store.updateCase(current.id, {
        holdReason: null,
        verifiedAt: now,
        verifiedState: "not_finished",
      });

      if (mode === "test") {
        // Test mode: show that an email would go out, send nothing.
        summary.wouldEmail++;
        continue;
      }

      // ---- Live mode gates before drafting ----
      if (!approvalAt) {
        await holdCase(current, "awaiting_approval");
        continue;
      }
      if (!mailbox) {
        await holdCase(current, "mailbox_unavailable");
        continue;
      }

      const openProblem = await deps.store.findOpenContactedCase({
        signedInId: current.signedInId,
        step: current.step,
        excludeCaseId: current.id,
      });
      if (openProblem) {
        await holdCase(current, "already_contacted_open_problem");
        continue;
      }

      // Draft in memory only (feedback-guess: three lines). Never persisted.
      let draft: ReturnType<typeof buildWrongGuessEmail>;
      try {
        draft = buildWrongGuessEmail(current);
      } catch {
        await holdCase(current, "send_failed");
        continue;
      }

      // ---- Immediately before sending: recheck everything ----
      // (a) identity still matches a verified directory email
      const latestIdentity = await resolveVerifiedIdentity(current.signedInId, directory);
      if (!latestIdentity.matched) {
        await holdCase(current, "identity_unmatched");
        continue;
      }
      if (
        latestIdentity.userId !== current.userId ||
        latestIdentity.email !== current.verifiedEmail
      ) {
        current = await deps.store.updateCase(current.id, {
          userId: latestIdentity.userId,
          verifiedEmail: latestIdentity.email,
          identityStatus: "matched",
        });
      }

      // (b) contact permission (allowlist) and opt-outs
      if (!current.verifiedEmail || !allowedRecipients.has(current.verifiedEmail.toLowerCase())) {
        await holdCase(current, "recipient_not_allowed");
        continue;
      }
      let optedOut = false;
      try {
        optedOut = await deps.store.isOptedOut(current.verifiedEmail);
      } catch {
        await holdCase(current, "opted_out");
        continue;
      }
      if (optedOut) {
        await holdCase(current, "opted_out");
        continue;
      }

      // (c) completion: re-read the current result directly from the app
      const lateResult = await verifyNow(current);
      const lateDecision = evaluateVerification(current, lateResult);
      if (lateDecision.action === "hold") {
        await holdCase(current, lateDecision.holdReason ?? "verification_unavailable", {
          verifiedAt: now,
          verifiedState: "unknown",
        });
        continue; // draft discarded
      }
      if (lateDecision.action === "close") {
        await closeCaseSkip(current, normalizeCloseReason(lateDecision.closeReason), {
          verifiedAt: now,
          verifiedState: "finished",
        });
        continue; // late success: draft discarded
      }
      await deps.store.updateCase(current.id, {
        holdReason: null,
        verifiedAt: now,
        verifiedState: "not_finished",
      });

      // (d) send window still open
      if (now.getTime() - current.flaggedAt.getTime() > sendWindowMs) {
        await closeCaseSkip(current, "send_window_expired");
        continue;
      }

      // (e) prior sends: one message per user per open problem
      const latestOpenProblem = await deps.store.findOpenContactedCase({
        signedInId: current.signedInId,
        step: current.step,
        excludeCaseId: current.id,
      });
      if (latestOpenProblem) {
        await holdCase(current, "already_contacted_open_problem");
        continue;
      }

      // (f) Sent folder check before sending/retrying an uncertain send
      const rfcMessageId = deterministicRfcMessageId(current.id);
      let sentRef: { mailbox: string; messageId: string; threadId: string } | null = null;
      try {
        sentRef = await mailbox.findSentByRfcMessageId(rfcMessageId);
      } catch {
        await holdCase(current, "mailbox_unavailable");
        continue;
      }

      let wasAlreadySent = Boolean(sentRef);
      if (!sentRef) {
        try {
          sentRef = await mailbox.sendMessage({
            to: current.verifiedEmail,
            subject: draft.subject,
            body: draft.text,
            rfcMessageId,
          });
        } catch (error) {
          // Uncertain send: check Sent before recording a failure or retrying.
          try {
            sentRef = await mailbox.findSentByRfcMessageId(rfcMessageId);
          } catch {
            sentRef = null;
          }
          if (!sentRef) {
            await deps.store.recordEmail({
              caseId: current.id,
              to: current.verifiedEmail,
              subject: draft.subject,
              body: draft.text,
              status: "failed",
              error: sanitizeError(error),
              mailbox: mailbox.name,
              messageId: null,
              threadId: null,
              rfcMessageId,
              createdAt: now,
              sentAt: null,
            });
            await holdCase(current, "send_failed");
            continue;
          }
          wasAlreadySent = true;
        }
      }

      // Verify the sent copy and the reply thread before marking emailed.
      let sentCopy = null;
      try {
        sentCopy = await mailbox.getSentMessage(sentRef.messageId);
      } catch {
        sentCopy = null;
      }
      const copyMatches = sentCopyMatches(sentCopy, {
        to: current.verifiedEmail,
        subject: draft.subject,
        body: draft.text,
      });
      let threadStatus: Awaited<ReturnType<FeedbackMailbox["checkThread"]>> | null = null;
      try {
        threadStatus = await mailbox.checkThread(sentRef.threadId, sentRef.messageId);
      } catch {
        threadStatus = null;
      }

      if (!copyMatches || !threadStatus?.readable) {
        await deps.store.recordEmail({
          caseId: current.id,
          to: current.verifiedEmail,
          subject: draft.subject,
          body: draft.text,
          status: "failed",
          error: copyMatches ? "thread_unverified" : "sent_copy_unverified",
          mailbox: sentRef.mailbox,
          messageId: sentRef.messageId,
          threadId: sentRef.threadId,
          rfcMessageId,
          createdAt: now,
          sentAt: null,
        });
        await holdCase(current, "sent_copy_unverified", {
          mailbox: sentRef.mailbox,
          messageId: sentRef.messageId,
          threadId: sentRef.threadId,
        });
        continue;
      }

      await deps.store.recordEmail({
        caseId: current.id,
        to: current.verifiedEmail,
        subject: draft.subject,
        body: draft.text,
        status: "sent",
        error: null,
        mailbox: sentRef.mailbox,
        messageId: sentRef.messageId,
        threadId: sentRef.threadId,
        rfcMessageId,
        createdAt: now,
        sentAt: now,
      });
      assertStageTransition(current.stage, "EMAILED");
      await deps.store.updateCase(current.id, {
        stage: "EMAILED",
        emailedAt: now,
        mailbox: sentRef.mailbox,
        messageId: sentRef.messageId,
        threadId: sentRef.threadId,
        threadVerifiedAt: now,
        holdReason: null,
      });
      await deps.store.addTransition({
        caseId: current.id,
        fromStage: current.stage,
        toStage: "EMAILED",
        reason: wasAlreadySent ? "recovered_from_sent" : "wrong_guess_sent",
        actor: "system",
        createdAt: now,
      });
      summary.sent++;
    }

    // 4b. feedback-recheck: verify proposed fix + release inclusion + live proof,
    // notify everyone who hit the same failure on the affected version, close
    // verified cases, and keep checking closed threads for still-broken replies.
    const releaseLookup = deps.releaseLookup ?? createGitHubReleaseLookupFromEnv(env);
    const recheck = await runFeedbackRecheck({
      store: deps.store,
      mailbox,
      releaseLookup,
      mode,
      now,
      approvalAt,
      allowedRecipients,
      sendWindowMs,
      verifyIdentity: (signedInId) => resolveVerifiedIdentity(signedInId, directory),
    });
    summary.releaseProof += recheck.releaseProof;
    summary.affected += recheck.affected;
    summary.notified += recheck.notified;
    summary.reopened += recheck.reopened;
    summary.drafts += recheck.drafts;
    summary.held += recheck.held;
    summary.heldCases += recheck.held;

    // 5. Heartbeat + next check time.
    const latestAfter = await deps.store.latestEventOccurredAt();
    const watermark =
      previous?.watermark && latestAfter
        ? new Date(Math.max(previous.watermark.getTime(), latestAfter.getTime()))
        : latestAfter ?? previous?.watermark ?? null;

    await deps.store.saveState({
      id: "singleton",
      mode,
      lastCheckAt: now,
      nextCheckAt,
      lastStatus: "ok",
      lastError: null,
      watermark,
      consecutiveFailures: 0,
      lastAlertAt: alerts.length > 0 ? now : previous?.lastAlertAt ?? null,
      approvalAt: previous?.approvalAt ?? null,
      approvedBy: previous?.approvedBy ?? null,
    });
    stateWritten = true;

    summary.alerts = alerts;
    summary.emailsSent = await deps.store.countEmailsByStatus("sent").catch(() => 0);
    summary.oneCase = await currentOneCase(deps.store, mode).catch(() => null);
    return summary;
  } catch (error) {
    const message = sanitizeError(error);
    const failureAlert: FeedbackLoopAlert = {
      kind: "check_failed",
      message: `Feedback loop check failed: ${message}`,
      createdAt: now,
    };

    if (!stateWritten) {
      try {
        await deps.store.saveState({
          id: "singleton",
          mode,
          lastCheckAt: now,
          nextCheckAt,
          lastStatus: "failed",
          lastError: message,
          watermark: previous?.watermark ?? null,
          consecutiveFailures: (previous?.consecutiveFailures ?? 0) + 1,
          lastAlertAt: now,
          approvalAt: previous?.approvalAt ?? null,
          approvedBy: previous?.approvedBy ?? null,
        });
      } catch {
        // Even the heartbeat could not be written (for example DB is down).
      }
    }

    alerts.push({ kind: failureAlert.kind, message: failureAlert.message });
    try {
      await deps.store.recordAlert({
        kind: failureAlert.kind,
        message: failureAlert.message,
        createdAt: failureAlert.createdAt,
      });
    } catch {
      // Best effort.
    }
    await notifyAlert(deps.alertNotifier, failureAlert);

    let oneCase: CaseView | null = null;
    let emailsSent = 0;
    try {
      oneCase = await currentOneCase(deps.store, mode);
      emailsSent = await deps.store.countEmailsByStatus("sent");
    } catch {
      // Summary still reports the failure.
    }

    return {
      ...baseSummary(mode, now, nextCheckAt, elapsedMinutes),
      ok: false,
      error: message,
      alerts,
      emailsSent,
      oneCase,
    };
  }
}
