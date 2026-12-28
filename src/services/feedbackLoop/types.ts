/**
 * Feedback Loop domain types ("Catch the moment someone gets stuck").
 *
 * All records here map 1:1 to the private app database tables created in
 * prisma/migrations/20261226120000_feedback_loop. Raw PII and real case data
 * never belong in feedback-loop/*.md — only rules and anonymous examples.
 */

export const FEEDBACK_LOOP_EVENT_KINDS = ["CLICK", "ERROR", "CANCEL", "START", "FINISH"] as const;
export type FeedbackLoopEventKind = (typeof FEEDBACK_LOOP_EVENT_KINDS)[number];

export const FEEDBACK_LOOP_STAGES = [
  "FLAGGED",
  "EMAILED",
  "CORRECTED",
  "FIX_PROPOSED",
  "RELEASED",
  "NOTIFIED",
  "CLOSED",
] as const;
export type FeedbackLoopStage = (typeof FEEDBACK_LOOP_STAGES)[number];

/** Every stage except CLOSED, in workflow order. */
export const OPEN_FEEDBACK_LOOP_STAGES: readonly FeedbackLoopStage[] = FEEDBACK_LOOP_STAGES.filter(
  (stage) => stage !== "CLOSED",
);

export type FeedbackLoopMode = "test" | "live";

export type SignalReason =
  | "click_burst"
  | "error_burst"
  | "cancel_burst"
  | "started_no_finish"
  | "failed_result";

export type HoldReason =
  | "identity_unmatched"
  | "stale_verification"
  | "verification_unavailable"
  | "recipient_not_allowed"
  | "opted_out"
  | "awaiting_approval"
  | "mailbox_unavailable"
  | "already_contacted_open_problem"
  | "sent_copy_unverified"
  | "send_failed"
  | "release_unverified"
  | "live_verification_missing"
  | "uncertain_match"
  | "fix_notice_drafted";

export type VerificationState = "finished" | "not_finished" | "unknown";

/** Event as reported by an app or analytics source, before persistence. */
export interface FeedbackEventInput {
  eventId: string;
  signedInId: string;
  step: string;
  attemptId: string;
  kind: FeedbackLoopEventKind;
  occurredAt: Date;
  receivedAt?: Date;
  appVersion?: string;
  success?: boolean | null;
  expectedCount?: number | null;
  actualCount?: number | null;
  subjectId?: string | null;
  metadata?: Record<string, unknown> | null;
  source?: string;
}

export interface StoredFeedbackEvent extends FeedbackEventInput {
  id: string;
  receivedAt: Date;
  appVersion: string;
  source: string;
  caseId: string | null;
}

/** One row = one user getting stuck at one step in one attempt. */
export interface FeedbackLoopCaseRecord {
  id: string;
  signedInId: string;
  userId: string | null;
  verifiedEmail: string | null;
  identityStatus: "matched" | "unmatched";
  step: string;
  attemptId: string;
  subjectId: string | null;
  stage: FeedbackLoopStage;
  holdReason: string | null;
  reason: SignalReason;
  expectedResult: string | null;
  actualResult: string | null;
  expectedCount: number | null;
  actualCount: number | null;
  appVersion: string | null;
  evidenceCount: number;
  firstSignalAt: Date;
  lastSignalAt: Date;
  flaggedAt: Date;
  verifiedAt: Date | null;
  verifiedState: VerificationState | null;
  emailedAt: Date | null;
  mailbox: string | null;
  messageId: string | null;
  threadId: string | null;
  threadVerifiedAt: Date | null;
  correctedAt: Date | null;
  correctionText: string | null;
  fixProposedAt: Date | null;
  fixProposalRef: string | null;
  releasedAt: Date | null;
  releaseVersion: string | null;
  notifiedAt: Date | null;
  fixNoticeMailbox: string | null;
  fixNoticeMessageId: string | null;
  fixNoticeThreadId: string | null;
  fixNoticeAt: Date | null;
  fixNoticeRelease: string | null;
  reopenedAt: Date | null;
  reopenCount: number;
  closedAt: Date | null;
  closeReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FeedbackLoopTransitionRecord {
  id: string;
  caseId: string;
  fromStage: FeedbackLoopStage | null;
  toStage: FeedbackLoopStage;
  reason: string | null;
  actor: string;
  createdAt: Date;
}

export interface FeedbackLoopEmailRecord {
  id: string;
  caseId: string;
  to: string | null;
  subject: string;
  body: string;
  status: "suppressed_test" | "sent" | "failed";
  error: string | null;
  mailbox: string | null;
  messageId: string | null;
  threadId: string | null;
  rfcMessageId: string | null;
  createdAt: Date;
  sentAt: Date | null;
}

export interface FeedbackLoopStateRecord {
  id: string;
  mode: FeedbackLoopMode;
  lastCheckAt: Date | null;
  nextCheckAt: Date | null;
  lastStatus: "ok" | "failed" | null;
  lastError: string | null;
  watermark: Date | null;
  consecutiveFailures: number;
  lastAlertAt: Date | null;
  approvalAt: Date | null;
  approvedBy: string | null;
  updatedAt: Date;
}

export interface FeedbackLoopAlertRecord {
  id: string;
  kind: "check_failed" | "check_behind";
  message: string;
  createdAt: Date;
}

export interface FeedbackSignal {
  signedInId: string;
  step: string;
  attemptId: string;
  reason: SignalReason;
  reasons: SignalReason[];
  expectedResult: string | null;
  actualResult: string | null;
  expectedCount: number | null;
  actualCount: number | null;
  appVersion: string | null;
  firstSignalAt: Date;
  lastSignalAt: Date;
  evidenceCount: number;
  subjectId: string | null;
}

export interface PendingStart {
  signedInId: string;
  step: string;
  attemptId: string;
  startedAt: Date;
  dueAt: Date;
  ageMs: number;
}

export interface VerificationResult {
  state: VerificationState;
  observedAt: Date;
  detail?: string;
}

/** Serialisable view of one case used by status output and APIs. */
export interface CaseView {
  id: string;
  stage: FeedbackLoopStage;
  holdReason: string | null;
  reason: SignalReason;
  step: string;
  attemptId: string;
  signedInId: string;
  verifiedEmail: string | null;
  identityStatus: "matched" | "unmatched";
  expectedResult: string | null;
  actualResult: string | null;
  expectedCount: number | null;
  actualCount: number | null;
  appVersion: string | null;
  evidenceCount: number;
  firstSignalAt: string;
  lastSignalAt: string;
  flaggedAt: string;
  nextAction: string;
}

export interface CheckSummary {
  ok: boolean;
  mode: FeedbackLoopMode;
  checkedAt: string;
  nextCheckAt: string;
  eventsInserted: number;
  duplicatesIgnored: number;
  newCases: number;
  mergedCases: number;
  pendingStarts: number;
  heldCases: number;
  closedSkips: number;
  wouldEmail: number;
  emailsSent: number;
  /** Per-run counts shown in status: sent this run, skipped, held, elapsed since prior check. */
  sent: number;
  skipped: number;
  held: number;
  elapsedMinutes: number;
  /** feedback-recheck per-run counts. */
  releaseProof: number;
  affected: number;
  notified: number;
  reopened: number;
  drafts: number;
  alerts: Array<{ kind: string; message: string }>;
  error?: string;
  oneCase: CaseView | null;
}

export interface FeedbackLoopStatus {
  mode: FeedbackLoopMode;
  state: {
    lastCheckAt: string | null;
    nextCheckAt: string | null;
    lastStatus: "ok" | "failed" | null;
    lastError: string | null;
    consecutiveFailures: number;
    overdue: boolean;
  };
  counts: Record<FeedbackLoopStage, number>;
  emailsSent: number;
  /** Status line: elapsed minutes since last check, sent, skipped and held counts. */
  elapsedMinutes: number;
  sent: number;
  skipped: number;
  held: number;
  releaseProof: number;
  affected: number;
  notified: number;
  reopened: number;
  drafts: number;
  approval: { approved: boolean; approvedAt: string | null; approvedBy: string | null };
  openCases: number;
  oneCase: CaseView | null;
  recentAlerts: Array<{ kind: string; message: string; createdAt: string }>;
}
export interface ReleaseProofRecord {
  id: string;
  step: string;
  releaseVersion: string;
  fixProposalRef: string;
  verified: boolean;
  method: string;
  evidence: string | null;
  testAccount: string;
  checkedAt: Date;
  createdAt: Date;
}

export interface NewReleaseProofInput {
  step: string;
  releaseVersion: string;
  fixProposalRef: string;
  verified: boolean;
  method: string;
  evidence?: string | null;
  testAccount: string;
  checkedAt: Date;
}

export interface FeedbackLoopNoticeRecord {
  id: string;
  personKey: string;
  issueKey: string;
  releaseVersion: string;
  caseId: string;
  status: "draft" | "sent" | "failed";
  to: string | null;
  subject: string | null;
  body: string;
  mailbox: string | null;
  messageId: string | null;
  threadId: string | null;
  rfcMessageId: string | null;
  inOriginalThread: boolean;
  error: string | null;
  createdAt: Date;
  sentAt: Date | null;
}

export interface NewNoticeInput {
  personKey: string;
  issueKey: string;
  releaseVersion: string;
  caseId: string;
  status: "draft" | "sent" | "failed";
  to: string | null;
  subject: string | null;
  body: string;
  mailbox?: string | null;
  messageId?: string | null;
  threadId?: string | null;
  rfcMessageId?: string | null;
  inOriginalThread?: boolean;
  error?: string | null;
  sentAt?: Date | null;
}

export type ReplyClassification = "still_broken" | "unrelated" | "uncertain" | "acknowledged";

export interface FeedbackLoopReplyRecord {
  id: string;
  caseId: string;
  threadId: string;
  messageId: string;
  fromEmail: string | null;
  body: string;
  classification: ReplyClassification;
  releaseVersion: string | null;
  createdAt: Date;
}