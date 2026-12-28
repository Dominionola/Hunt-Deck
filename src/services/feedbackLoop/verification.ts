import type { FeedbackLoopCaseRecord, HoldReason, VerificationResult } from "./types";
import { KNOWN_FEEDBACK_STEPS, type KnownFeedbackStep } from "./rules";

/**
 * Current-result verification against the app's own data.
 * "Before drafting, verify the current result in my app. Hold stale data."
 */

export interface ApplicationSnapshot {
  exists: boolean;
  tailoredResumeReady: boolean;
  coverLetterReady: boolean;
  applied: boolean;
  updatedAt: Date | null;
  /** When the snapshot was read directly from the app (freshness for stale-data holds). */
  observedAt?: Date;
}

export interface AppResultLookup {
  /** Returns null when the lookup itself is unavailable (treated as unknown). */
  getApplicationSnapshot(userId: string, applicationId: string): Promise<ApplicationSnapshot | null>;
}

export interface PrismaApplicationReader {
  application: {
    findFirst(args: {
      where: { id: string; userId: string };
      select: {
        tailoredResumeUrl: true;
        coverLetterText: true;
        interviewNotes: true;
        status: true;
        appliedAt: true;
        updatedAt: true;
      };
    }): Promise<{
      tailoredResumeUrl: string | null;
      coverLetterText: string | null;
      interviewNotes: string | null;
      status: string;
      appliedAt: Date | null;
      updatedAt: Date;
    } | null>;
  };
}

function hasTailoredPack(interviewNotes: string | null): boolean {
  if (!interviewNotes) return false;
  try {
    const meta = JSON.parse(interviewNotes) as { stage?: unknown; tailoredPack?: unknown };
    return meta.stage === "tailored" || Boolean(meta.tailoredPack);
  } catch {
    return false;
  }
}

export function createPrismaAppResultLookup(db: PrismaApplicationReader): AppResultLookup {
  return {
    async getApplicationSnapshot(userId, applicationId) {
      // requireAuthenticatedUser guarantees ownership; never trust an unmatched userId.
      const app = await db.application.findFirst({
        where: { id: applicationId, userId },
        select: {
          tailoredResumeUrl: true,
          coverLetterText: true,
          interviewNotes: true,
          status: true,
          appliedAt: true,
          updatedAt: true,
        },
      });
      if (!app) return null;
      const coverLetterReady = Boolean(app.coverLetterText && app.coverLetterText.trim().length > 0);
      return {
        exists: true,
        tailoredResumeReady:
          Boolean(app.tailoredResumeUrl && app.tailoredResumeUrl.trim().length > 0) ||
          coverLetterReady ||
          hasTailoredPack(app.interviewNotes),
        coverLetterReady,
        applied: app.appliedAt !== null || ["APPLIED", "INTERVIEWING", "OFFER"].includes(app.status),
        updatedAt: app.updatedAt,
        observedAt: new Date(),
      };
    },
  };
}

export function isKnownFeedbackStep(step: string): step is KnownFeedbackStep {
  return (KNOWN_FEEDBACK_STEPS as readonly string[]).includes(step);
}

export function isFinishedForStep(step: string, snapshot: ApplicationSnapshot): boolean | null {
  switch (step) {
    case "save_job":
      return snapshot.exists;
    case "tailor_resume":
      return snapshot.tailoredResumeReady;
    case "tailor_cover_letter":
      return snapshot.coverLetterReady;
    case "apply_job":
      return snapshot.applied;
    default:
      return null;
  }
}

/**
 * Verify what is true in the app right now for this case. If the application
 * row is gone, the step is unknown, or no subjectId was recorded, the result
 * is unknown so the case is held rather than drafted.
 */
export function createCaseVerifier(lookup: AppResultLookup) {
  return async (caseRecord: FeedbackLoopCaseRecord): Promise<VerificationResult> => {
    if (!caseRecord.userId || !caseRecord.subjectId) {
      return { state: "unknown", observedAt: new Date(0), detail: "missing_identity_or_subject" };
    }
    if (!isKnownFeedbackStep(caseRecord.step)) {
      return { state: "unknown", observedAt: new Date(0), detail: "unknown_step" };
    }
    let snapshot: ApplicationSnapshot | null;
    try {
      snapshot = await lookup.getApplicationSnapshot(caseRecord.userId, caseRecord.subjectId);
    } catch {
      return { state: "unknown", observedAt: new Date(0), detail: "lookup_failed" };
    }
    if (!snapshot || !snapshot.exists) {
      return { state: "unknown", observedAt: new Date(0), detail: "not_found" };
    }
    const finished = isFinishedForStep(caseRecord.step, snapshot);
    if (finished === null) {
      return { state: "unknown", observedAt: new Date(0), detail: "unknown_step" };
    }
    return {
      state: finished ? "finished" : "not_finished",
      // A live row read is fresh at read time; updatedAt alone predates events
      // recorded right after a write and would falsely look stale.
      observedAt: snapshot.observedAt ?? snapshot.updatedAt ?? new Date(0),
      detail: finished ? "current_result_finished" : "current_result_not_finished",
    };
  };
}

export interface VerificationDecision {
  action: "close" | "hold" | "draft";
  holdReason?: HoldReason;
  closeReason?: string;
}

/**
 * Decide what to do with a case after reading the app's current result:
 * - finished now -> close as a skip (already finished) with a reason.
 * - unknown or observation older than the latest signal -> hold (stale/unavailable).
 * - confirmed not finished -> clear to draft.
 */
export function evaluateVerification(
  caseRecord: Pick<FeedbackLoopCaseRecord, "lastSignalAt">,
  result: VerificationResult,
): VerificationDecision {
  if (
    result.state === "unknown" ||
    !(result.observedAt instanceof Date) ||
    Number.isNaN(result.observedAt.getTime()) ||
    result.observedAt.getTime() <= 0
  ) {
    return { action: "hold", holdReason: "verification_unavailable" };
  }
  if (result.observedAt.getTime() < caseRecord.lastSignalAt.getTime()) {
    return { action: "hold", holdReason: "stale_verification" };
  }
  if (result.state === "finished") {
    return { action: "close", closeReason: "already_finished" };
  }
  return { action: "draft" };
}
