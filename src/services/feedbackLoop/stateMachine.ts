import { FEEDBACK_LOOP_STAGES, type FeedbackLoopStage } from "./types";

export class FeedbackLoopTransitionError extends Error {
  readonly code: "INVALID_TRANSITION" | "CLOSE_REASON_REQUIRED" | "ALREADY_CLOSED";

  constructor(code: FeedbackLoopTransitionError["code"], message: string) {
    super(message);
    this.name = "FeedbackLoopTransitionError";
    this.code = code;
  }
}

export const STAGE_ORDER: readonly FeedbackLoopStage[] = FEEDBACK_LOOP_STAGES;

export function nextStage(stage: FeedbackLoopStage): FeedbackLoopStage | null {
  const index = STAGE_ORDER.indexOf(stage);
  if (index < 0 || index >= STAGE_ORDER.length - 1) return null;
  return STAGE_ORDER[index + 1];
}

export function normalizeCloseReason(reason: string | null | undefined): string {
  return (reason ?? "").replace(/\s+/g, " ").trim();
}

export function assertValidCloseReason(reason: string | null | undefined): string {
  const normalized = normalizeCloseReason(reason);
  if (normalized.length < 3) {
    throw new FeedbackLoopTransitionError(
      "CLOSE_REASON_REQUIRED",
      "Closing a case requires a reason (at least 3 characters).",
    );
  }
  if (normalized.length > 500) {
    throw new FeedbackLoopTransitionError(
      "CLOSE_REASON_REQUIRED",
      "Close reason must be 500 characters or fewer.",
    );
  }
  return normalized;
}

/**
 * flagged -> emailed -> corrected -> fix proposed -> released -> notified -> closed.
 * A case may only advance to the immediate next stage. CLOSED may be entered
 * from any non-closed stage as a skip, but only with a non-empty reason.
 */
export function assertStageTransition(
  from: FeedbackLoopStage,
  to: FeedbackLoopStage,
  options?: { closeReason?: string | null },
): void {
  if (from === "CLOSED") {
    throw new FeedbackLoopTransitionError("ALREADY_CLOSED", "A closed case cannot change stage.");
  }
  if (to === "CLOSED") {
    assertValidCloseReason(options?.closeReason);
    return;
  }
  if (nextStage(from) !== to) {
    throw new FeedbackLoopTransitionError(
      "INVALID_TRANSITION",
      `Cannot move a case from ${from} to ${to}. Expected ${nextStage(from) ?? "no further stage"}.`,
    );
  }
}

/**
 * Explicit reopen path: only a closed case can be reopened, and it re-enters
 * at CORRECTED (still broken -> needs a new fix) without changing its ID or issue.
 */
export function assertReopenTransition(from: FeedbackLoopStage, to: FeedbackLoopStage): void {
  if (from !== "CLOSED" || to !== "CORRECTED") {
    throw new FeedbackLoopTransitionError(
      "INVALID_TRANSITION",
      `Only CLOSED → CORRECTED is a valid reopen transition (got ${from} → ${to}).`,
    );
  }
}

export function canAdvance(from: FeedbackLoopStage, to: FeedbackLoopStage): boolean {
  try {
    assertStageTransition(from, to);
    return true;
  } catch {
    return false;
  }
}

export function canClose(from: FeedbackLoopStage, reason: string | null | undefined): boolean {
  try {
    assertStageTransition(from, "CLOSED", { closeReason: reason });
    return true;
  } catch {
    return false;
  }
}
