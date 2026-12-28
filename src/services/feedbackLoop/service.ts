import { randomUUID } from "node:crypto";
import { db } from "../../lib/db";
import type { FeedbackLoopCasePatch } from "../../lib/validations/feedbackLoop";
import { getAppVersion } from "./config";
import { FeedbackLoopTransitionError, assertStageTransition, nextStage } from "./stateMachine";
import { createPrismaFeedbackLoopStore, type FeedbackLoopStore } from "./store";
import type { FeedbackEventInput, FeedbackLoopCaseRecord } from "./types";

/**
 * Record one canonical app event. Returns inserted=false when eventId was
 * already stored (duplicate events are ignored, never merged into counts).
 */
export async function ingestFeedbackLoopEvents(
  store: FeedbackLoopStore,
  events: readonly FeedbackEventInput[],
): Promise<{ inserted: number; duplicates: number }> {
  return store.insertEvents(events);
}

/**
 * Record the single owner approval that unlocks live first emails and fix
 * notices. Until this is stored, live mode holds every flagged case as
 * `awaiting_approval`. Approval applies to both first emails and fix notices.
 */
export async function approveFeedbackLoop(
  store: FeedbackLoopStore,
  approvedBy: string,
  now: Date = new Date(),
): Promise<void> {
  const name = approvedBy.trim();
  if (name.length < 2) throw new Error("approvedBy is required.");
  const state = await store.getState();
  await store.saveState({
    id: "singleton",
    mode: state?.mode ?? "test",
    lastCheckAt: state?.lastCheckAt ?? null,
    nextCheckAt: state?.nextCheckAt ?? null,
    lastStatus: state?.lastStatus ?? null,
    lastError: state?.lastError ?? null,
    watermark: state?.watermark ?? null,
    consecutiveFailures: state?.consecutiveFailures ?? 0,
    lastAlertAt: state?.lastAlertAt ?? null,
    approvalAt: now,
    approvedBy: name,
  });
}

/** Record an opt-out so every later check holds that recipient. */
export async function optOutFeedbackLoop(
  store: FeedbackLoopStore,
  email: string,
  reason?: string | null,
): Promise<void> {
  await store.recordOptOut(email, reason ?? null);
}

export interface ServerFeedbackEventInput {
  step: string;
  attemptId: string;
  kind: FeedbackEventInput["kind"];
  occurredAt?: Date;
  success?: boolean;
  expectedCount?: number;
  actualCount?: number;
  subjectId?: string;
  appVersion?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Best-effort server-side instrumentation for core app flows. Identity is the
 * authenticated Supabase authSubject; if the account has none we skip rather
 * than guess. Never throws into the calling route.
 */
export async function recordServerFeedbackEvent(
  user: { authSubject: string | null },
  event: ServerFeedbackEventInput,
  options?: { store?: FeedbackLoopStore },
): Promise<void> {
  if (!user.authSubject) return;
  try {
    const store = options?.store ?? createPrismaFeedbackLoopStore(db);
    await store.insertEvents([
      {
        eventId: `srv:${randomUUID()}`,
        signedInId: user.authSubject,
        step: event.step,
        attemptId: event.attemptId,
        kind: event.kind,
        occurredAt: event.occurredAt ?? new Date(),
        appVersion: event.appVersion ?? getAppVersion(),
        success: event.success,
        expectedCount: event.expectedCount,
        actualCount: event.actualCount,
        subjectId: event.subjectId,
        metadata: event.metadata ?? null,
        source: "app",
      },
    ]);
  } catch {
    // Instrumentation must never break the user-facing flow.
  }
}

/**
 * Operator workflow transitions:
 * flagged -> emailed -> corrected -> fix proposed -> released -> notified -> closed.
 * Closing (from any open stage) skips the remaining stages and requires a reason.
 */
export async function patchFeedbackLoopCase(
  store: FeedbackLoopStore,
  caseId: string,
  input: FeedbackLoopCasePatch,
  options?: { actor?: string; now?: Date },
): Promise<FeedbackLoopCaseRecord> {
  const actor = options?.actor ?? "admin";
  const now = options?.now ?? new Date();
  const existing = await store.getCaseById(caseId);
  if (!existing) {
    throw new FeedbackLoopTransitionError("INVALID_TRANSITION", "Case not found.");
  }

  if (input.action === "close") {
    assertStageTransition(existing.stage, "CLOSED", { closeReason: input.reason });
    const closeReason = (input.reason ?? "").replace(/\s+/g, " ").trim();
    const updated = await store.updateCase(existing.id, {
      stage: "CLOSED",
      closedAt: now,
      closeReason,
      holdReason: null,
    });
    await store.addTransition({
      caseId: existing.id,
      fromStage: existing.stage,
      toStage: "CLOSED",
      reason: input.note ? `${closeReason} — ${input.note.slice(0, 300)}` : closeReason,
      actor,
      createdAt: now,
    });
    return updated;
  }

  // action === "advance": only the immediate next stage is allowed.
  const next = nextStage(existing.stage);
  if (!next) {
    throw new FeedbackLoopTransitionError("ALREADY_CLOSED", "A closed case cannot change stage.");
  }
  if (next === "CLOSED") {
    assertStageTransition(existing.stage, "CLOSED", { closeReason: input.reason });
  } else {
    assertStageTransition(existing.stage, next);
  }

  const patch: Parameters<FeedbackLoopStore["updateCase"]>[1] = { stage: next };
  switch (next) {
    case "EMAILED":
      patch.emailedAt = now;
      break;
    case "CORRECTED":
      if (!input.correctionText) {
        throw new FeedbackLoopTransitionError(
          "INVALID_TRANSITION",
          "Moving to CORRECTED requires correctionText.",
        );
      }
      patch.correctedAt = now;
      patch.correctionText = input.correctionText;
      break;
    case "FIX_PROPOSED":
      if (!input.fixProposalRef) {
        throw new FeedbackLoopTransitionError(
          "INVALID_TRANSITION",
          "Moving to FIX_PROPOSED requires fixProposalRef.",
        );
      }
      patch.fixProposedAt = now;
      patch.fixProposalRef = input.fixProposalRef;
      break;
    case "RELEASED":
      if (!input.releaseVersion) {
        throw new FeedbackLoopTransitionError(
          "INVALID_TRANSITION",
          "Moving to RELEASED requires releaseVersion.",
        );
      }
      patch.releasedAt = now;
      patch.releaseVersion = input.releaseVersion;
      break;
    case "NOTIFIED":
      patch.notifiedAt = now;
      break;
    case "CLOSED":
      patch.closedAt = now;
      patch.closeReason = (input.reason ?? "").replace(/\s+/g, " ").trim();
      patch.holdReason = null;
      break;
    default:
      break;
  }

  const updated = await store.updateCase(existing.id, patch);
  await store.addTransition({
    caseId: existing.id,
    fromStage: existing.stage,
    toStage: next,
    reason:
      input.reason ??
      input.note ??
      (next === "CORRECTED" ? "correction_received" : next === "FIX_PROPOSED" ? "fix_proposed" : next === "RELEASED" ? "fix_released" : null),
    actor,
    createdAt: now,
  });
  return updated;
}
