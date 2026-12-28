import type { FeedbackEventInput, FeedbackSignal, PendingStart, SignalReason } from "./types";

/**
 * Rules for turning raw product events into "stuck" signals.
 * The human-readable copy of these rules lives in feedback-loop/RULES.md;
 * keep both in sync when a threshold changes.
 */
export const FEEDBACK_LOOP_DEFAULTS = {
  /** Normal pause: 1 day after a saved start / unfinished attempt before it counts as stuck. */
  normalPauseMs: 24 * 60 * 60 * 1000,
  /** Background check cadence on the always-on worker. */
  checkIntervalMs: 10 * 60 * 1000,
  /** Scheduler tick that decides whether the next check is due. */
  schedulerTickMs: 60 * 1000,
  /** Alert when the stored nextCheckAt is older than this grace period. */
  behindGraceMs: 2 * 60 * 1000,
  /** First emails go out individually within one hour of the case being flagged. */
  sendWindowMs: 60 * 60 * 1000,
  /** How far back the check reads events. Add new jobs as steps arrive. */
  lookbackMs: 30 * 24 * 60 * 60 * 1000,
  /** Analytics is considered late when the app has newer events than analytics. */
  bursts: {
    click: { count: 5, windowMs: 60 * 1000 },
    error: { count: 3, windowMs: 10 * 60 * 1000 },
    cancel: { count: 2, windowMs: 10 * 60 * 1000 },
  },
} as const;

/**
 * Steps we can verify against current app data before drafting an email.
 * "Add the other jobs as I define them": add the step here and a verifier in
 * verification.ts; unknown steps are flagged but held instead of emailed.
 */
export const KNOWN_FEEDBACK_STEPS = [
  "save_job",
  "tailor_resume",
  "tailor_cover_letter",
  "apply_job",
] as const;
export type KnownFeedbackStep = (typeof KNOWN_FEEDBACK_STEPS)[number];

const REASON_PRIORITY: Record<SignalReason, number> = {
  failed_result: 5,
  error_burst: 4,
  cancel_burst: 3,
  click_burst: 2,
  started_no_finish: 1,
};

function eventKey(event: FeedbackEventInput): string {
  return `${event.signedInId}\u0000${event.step}\u0000${event.attemptId}`;
}

function isSuccessfulFinish(event: FeedbackEventInput): boolean {
  if (event.kind !== "FINISH") return false;
  if (event.success === false) return false;
  if (
    typeof event.expectedCount === "number" &&
    typeof event.actualCount === "number" &&
    event.actualCount < event.expectedCount
  ) {
    return false;
  }
  return true;
}

function isFailedFinish(event: FeedbackEventInput): boolean {
  return event.kind === "FINISH" && !isSuccessfulFinish(event);
}

/** Return the first window (by count) where `count` events of a kind occur inside `windowMs`. */
function findBurst(
  events: FeedbackEventInput[],
  count: number,
  windowMs: number,
): { start: Date; end: Date; count: number } | null {
  if (events.length < count) return null;
  for (let i = 0; i <= events.length - count; i++) {
    const start = events[i].occurredAt.getTime();
    const end = events[i + count - 1].occurredAt.getTime();
    if (end - start <= windowMs) {
      return { start: new Date(start), end: new Date(end), count };
    }
  }
  return null;
}

function describeCounts(
  expectedCount: number | null,
  actualCount: number | null,
  success: boolean | null | undefined,
): { expectedResult: string | null; actualResult: string | null } {
  if (expectedCount !== null || actualCount !== null) {
    const expected = expectedCount !== null ? `${expectedCount} items` : "successful result";
    const actual =
      actualCount !== null
        ? expectedCount !== null
          ? `${actualCount} of ${expectedCount} items`
          : `${actualCount} items`
        : "not reported";
    return { expectedResult: expected, actualResult: actual };
  }
  if (success === false) {
    return { expectedResult: "successful result", actualResult: "failed result" };
  }
  return { expectedResult: null, actualResult: null };
}

function dedupeEvents(events: readonly FeedbackEventInput[]): FeedbackEventInput[] {
  const seen = new Set<string>();
  const unique: FeedbackEventInput[] = [];
  for (const event of events) {
    if (!event.eventId || seen.has(event.eventId)) continue;
    seen.add(event.eventId);
    unique.push(event);
  }
  return unique;
}

export interface DetectStuckOptions {
  now: Date;
  normalPauseMs?: number;
}

export interface DetectStuckResult {
  flagged: FeedbackSignal[];
  pendingStarts: PendingStart[];
}

/**
 * Pure detector. Groups by (signedInId, step, attemptId) so repeat signals
 * merge into one case and duplicate eventIds are ignored.
 */
export function detectStuckSignals(
  rawEvents: readonly FeedbackEventInput[],
  options: DetectStuckOptions,
): DetectStuckResult {
  const now = options.now;
  const normalPauseMs = options.normalPauseMs ?? FEEDBACK_LOOP_DEFAULTS.normalPauseMs;
  const events = dedupeEvents(rawEvents);
  const groups = new Map<string, FeedbackEventInput[]>();

  for (const event of events) {
    const key = eventKey(event);
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }

  const flagged: FeedbackSignal[] = [];
  const pendingStarts: PendingStart[] = [];

  for (const group of groups.values()) {
    group.sort((a, b) => {
      const diff = a.occurredAt.getTime() - b.occurredAt.getTime();
      return diff !== 0 ? diff : a.eventId.localeCompare(b.eventId);
    });

    const first = group[0];
    const byKind = (kind: FeedbackEventInput["kind"]) => group.filter((e) => e.kind === kind);
    const clicks = byKind("CLICK");
    const errors = byKind("ERROR");
    const cancels = byKind("CANCEL");
    const starts = byKind("START");
    const finishes = byKind("FINISH");

    interface Candidate {
      reason: SignalReason;
      firstAt: Date;
      lastAt: Date;
      evidence: number;
    }
    const candidates: Candidate[] = [];

    const clickBurst = findBurst(
      clicks,
      FEEDBACK_LOOP_DEFAULTS.bursts.click.count,
      FEEDBACK_LOOP_DEFAULTS.bursts.click.windowMs,
    );
    if (clickBurst) {
      candidates.push({
        reason: "click_burst",
        firstAt: clickBurst.start,
        lastAt: clickBurst.end,
        evidence: clickBurst.count,
      });
    }

    const errorBurst = findBurst(
      errors,
      FEEDBACK_LOOP_DEFAULTS.bursts.error.count,
      FEEDBACK_LOOP_DEFAULTS.bursts.error.windowMs,
    );
    if (errorBurst) {
      candidates.push({
        reason: "error_burst",
        firstAt: errorBurst.start,
        lastAt: errorBurst.end,
        evidence: errorBurst.count,
      });
    }

    const cancelBurst = findBurst(
      cancels,
      FEEDBACK_LOOP_DEFAULTS.bursts.cancel.count,
      FEEDBACK_LOOP_DEFAULTS.bursts.cancel.windowMs,
    );
    if (cancelBurst) {
      candidates.push({
        reason: "cancel_burst",
        firstAt: cancelBurst.start,
        lastAt: cancelBurst.end,
        evidence: cancelBurst.count,
      });
    }

    const failedFinish = finishes.find(isFailedFinish) ?? null;
    if (failedFinish) {
      candidates.push({
        reason: "failed_result",
        firstAt: failedFinish.occurredAt,
        lastAt: failedFinish.occurredAt,
        evidence: 1,
      });
    }

    const hasSuccessfulFinish = finishes.some(isSuccessfulFinish);
    const firstStart = starts[0] ?? null;
    if (firstStart && !hasSuccessfulFinish) {
      const age = now.getTime() - firstStart.occurredAt.getTime();
      if (age >= normalPauseMs) {
        candidates.push({
          reason: "started_no_finish",
          firstAt: firstStart.occurredAt,
          lastAt: firstStart.occurredAt,
          evidence: 1,
        });
      } else if (!failedFinish && candidates.length === 0) {
        pendingStarts.push({
          signedInId: first.signedInId,
          step: first.step,
          attemptId: first.attemptId,
          startedAt: firstStart.occurredAt,
          dueAt: new Date(firstStart.occurredAt.getTime() + normalPauseMs),
          ageMs: Math.max(0, age),
        });
      }
    }

    if (candidates.length === 0) continue;

    candidates.sort((a, b) => {
      const priority = REASON_PRIORITY[b.reason] - REASON_PRIORITY[a.reason];
      return priority !== 0 ? priority : a.firstAt.getTime() - b.firstAt.getTime();
    });
    const primary = candidates[0];

    const countsEvent = failedFinish;
    const expectedCount = countsEvent?.expectedCount ?? null;
    const actualCount = countsEvent?.actualCount ?? null;
    const described = describeCounts(expectedCount, actualCount, countsEvent?.success);
    const appVersion = [...group].reverse().find((e) => e.appVersion && e.appVersion !== "unknown")?.appVersion ?? null;
    const subjectId =
      [...group].reverse().find((e) => typeof e.subjectId === "string" && e.subjectId.length > 0)?.subjectId ?? null;

    const firstSignalAt = new Date(Math.min(...candidates.map((c) => c.firstAt.getTime())));
    const lastSignalAt = new Date(Math.max(...candidates.map((c) => c.lastAt.getTime())));
    const evidenceCount = candidates.reduce((total, c) => total + c.evidence, 0);

    flagged.push({
      signedInId: first.signedInId,
      step: first.step,
      attemptId: first.attemptId,
      reason: primary.reason,
      reasons: candidateReasonsInOrder(candidates),
      expectedResult: described.expectedResult,
      actualResult: described.actualResult,
      expectedCount,
      actualCount,
      appVersion,
      firstSignalAt,
      lastSignalAt,
      evidenceCount,
      subjectId,
    });
  }

  flagged.sort((a, b) => {
    const byTime = a.lastSignalAt.getTime() - b.lastSignalAt.getTime();
    if (byTime !== 0) return byTime;
    return `${a.signedInId}:${a.step}:${a.attemptId}`.localeCompare(`${b.signedInId}:${b.step}:${b.attemptId}`);
  });
  pendingStarts.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

  return { flagged, pendingStarts };
}

function candidateReasonsInOrder(candidates: Array<{ reason: SignalReason }>): SignalReason[] {
  const seen = new Set<SignalReason>();
  const ordered: SignalReason[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.reason)) continue;
    seen.add(candidate.reason);
    ordered.push(candidate.reason);
  }
  return ordered;
}
