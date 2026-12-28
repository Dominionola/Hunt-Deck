import type {
  FeedbackLoopCase as PrismaFeedbackLoopCase,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import type {
  FeedbackEventInput,
  FeedbackLoopAlertRecord,
  FeedbackLoopCaseRecord,
  FeedbackLoopEmailRecord,
  FeedbackLoopEventKind,
  FeedbackLoopNoticeRecord,
  FeedbackLoopReplyRecord,
  FeedbackLoopStage,
  FeedbackLoopStateRecord,
  FeedbackLoopTransitionRecord,
  NewNoticeInput,
  NewReleaseProofInput,
  ReleaseProofRecord,
  ReplyClassification,
  SignalReason,
  StoredFeedbackEvent,
  VerificationState,
} from "./types";
import { isSignedInId, type VerifiedDirectoryUser } from "./identity";

export interface NewCaseInput {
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
}

export type CasePatch = Partial<
  Pick<
    FeedbackLoopCaseRecord,
    | "userId"
    | "verifiedEmail"
    | "identityStatus"
    | "stage"
    | "holdReason"
    | "reason"
    | "subjectId"
    | "expectedResult"
    | "actualResult"
    | "expectedCount"
    | "actualCount"
    | "appVersion"
    | "evidenceCount"
    | "lastSignalAt"
    | "verifiedAt"
    | "verifiedState"
    | "emailedAt"
    | "mailbox"
    | "messageId"
    | "threadId"
    | "threadVerifiedAt"
    | "correctedAt"
    | "correctionText"
    | "fixProposedAt"
    | "fixProposalRef"
    | "releasedAt"
    | "releaseVersion"
    | "notifiedAt"
    | "fixNoticeMailbox"
    | "fixNoticeMessageId"
    | "fixNoticeThreadId"
    | "fixNoticeAt"
    | "fixNoticeRelease"
    | "reopenedAt"
    | "reopenCount"
    | "closedAt"
    | "closeReason"
  >
>;

export type NoticePatch = Partial<
  Pick<
    FeedbackLoopNoticeRecord,
    | "status"
    | "to"
    | "subject"
    | "body"
    | "mailbox"
    | "messageId"
    | "threadId"
    | "rfcMessageId"
    | "inOriginalThread"
    | "error"
    | "sentAt"
  >
>;

export interface TransitionInput {
  caseId: string;
  fromStage: FeedbackLoopStage | null;
  toStage: FeedbackLoopStage;
  reason?: string | null;
  actor?: string;
  createdAt: Date;
}

export interface FeedbackLoopStore {
  insertEvents(events: readonly FeedbackEventInput[]): Promise<{ inserted: number; duplicates: number }>;
  listEvents(filter?: { since?: Date | null; limit?: number }): Promise<StoredFeedbackEvent[]>;
  latestEventOccurredAt(): Promise<Date | null>;
  getCaseByKey(key: { signedInId: string; step: string; attemptId: string }): Promise<FeedbackLoopCaseRecord | null>;
  getCaseById(id: string): Promise<FeedbackLoopCaseRecord | null>;
  createCase(input: NewCaseInput): Promise<FeedbackLoopCaseRecord>;
  updateCase(id: string, patch: CasePatch): Promise<FeedbackLoopCaseRecord>;
  listCases(filter?: { stages?: readonly FeedbackLoopStage[]; limit?: number }): Promise<FeedbackLoopCaseRecord[]>;
  addTransition(input: TransitionInput): Promise<void>;
  listTransitions(caseId: string): Promise<FeedbackLoopTransitionRecord[]>;
  recordEmail(input: Omit<FeedbackLoopEmailRecord, "id">): Promise<FeedbackLoopEmailRecord>;
  countEmailsByStatus(status: FeedbackLoopEmailRecord["status"]): Promise<number>;
  /** One message per user per open problem: has this user+step got another open, already-emailed case? */
  findOpenContactedCase(key: {
    signedInId: string;
    step: string;
    excludeCaseId: string;
  }): Promise<FeedbackLoopCaseRecord | null>;
  isOptedOut(email: string): Promise<boolean>;
  recordOptOut(email: string, reason?: string | null): Promise<void>;
  getState(): Promise<FeedbackLoopStateRecord | null>;
  saveState(state: Omit<FeedbackLoopStateRecord, "updatedAt">): Promise<FeedbackLoopStateRecord>;
  recordAlert(alert: Pick<FeedbackLoopAlertRecord, "kind" | "message" | "createdAt">): Promise<FeedbackLoopAlertRecord>;
  listAlerts(limit: number): Promise<FeedbackLoopAlertRecord[]>;
  findVerifiedUserBySignedInId(signedInId: string): Promise<VerifiedDirectoryUser | null>;
  // feedback-recheck: release proofs, fix notices, thread replies
  upsertReleaseProof(input: NewReleaseProofInput): Promise<ReleaseProofRecord>;
  findValidReleaseProof(key: {
    step: string;
    releaseVersion: string;
    fixProposalRef: string;
  }): Promise<ReleaseProofRecord | null>;
  countValidReleaseProofs(): Promise<number>;
  getNoticeByKey(key: {
    personKey: string;
    issueKey: string;
    releaseVersion: string;
  }): Promise<FeedbackLoopNoticeRecord | null>;
  createNotice(input: NewNoticeInput): Promise<FeedbackLoopNoticeRecord>;
  updateNotice(id: string, patch: NoticePatch): Promise<FeedbackLoopNoticeRecord>;
  listNotices(filter?: { status?: FeedbackLoopNoticeRecord["status"]; limit?: number }): Promise<FeedbackLoopNoticeRecord[]>;
  countNoticesByStatus(status: FeedbackLoopNoticeRecord["status"]): Promise<number>;
  insertReplyIfNew(
    input: Omit<FeedbackLoopReplyRecord, "id" | "createdAt"> & { createdAt?: Date },
  ): Promise<{ inserted: boolean; reply: FeedbackLoopReplyRecord | null }>;
  listRepliesByCase(caseId: string): Promise<FeedbackLoopReplyRecord[]>;
}

type EventRow = {
  id: string;
  eventId: string;
  source: string;
  signedInId: string;
  step: string;
  attemptId: string;
  kind: FeedbackLoopEventKind;
  occurredAt: Date;
  receivedAt: Date;
  appVersion: string;
  success: boolean | null;
  expectedCount: number | null;
  actualCount: number | null;
  subjectId: string | null;
  metadata: unknown;
  caseId: string | null;
};

function toMetadata(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

function toStoredEvent(row: EventRow): StoredFeedbackEvent {
  return {
    id: row.id,
    eventId: row.eventId,
    source: row.source,
    signedInId: row.signedInId,
    step: row.step,
    attemptId: row.attemptId,
    kind: row.kind,
    occurredAt: row.occurredAt,
    receivedAt: row.receivedAt,
    appVersion: row.appVersion,
    success: row.success,
    expectedCount: row.expectedCount,
    actualCount: row.actualCount,
    subjectId: row.subjectId,
    metadata: toMetadata(row.metadata),
    caseId: row.caseId,
  };
}

function toCaseRecord(row: PrismaFeedbackLoopCase): FeedbackLoopCaseRecord {
  return {
    ...row,
    identityStatus: row.identityStatus === "matched" ? "matched" : "unmatched",
    reason: row.reason as SignalReason,
    verifiedState:
      row.verifiedState === "finished" || row.verifiedState === "not_finished" || row.verifiedState === "unknown"
        ? row.verifiedState
        : null,
  };
}

export function createPrismaFeedbackLoopStore(db: PrismaClient): FeedbackLoopStore {
  return {
    async insertEvents(events) {
      if (events.length === 0) return { inserted: 0, duplicates: 0 };
      const rows: Prisma.FeedbackLoopEventCreateManyInput[] = events.map((event) => ({
        eventId: event.eventId,
        source: event.source ?? "app",
        signedInId: event.signedInId,
        step: event.step,
        attemptId: event.attemptId,
        kind: event.kind,
        occurredAt: event.occurredAt,
        receivedAt: event.receivedAt ?? new Date(),
        appVersion: event.appVersion && event.appVersion.trim() ? event.appVersion.trim().slice(0, 64) : "unknown",
        success: event.success ?? null,
        expectedCount: event.expectedCount ?? null,
        actualCount: event.actualCount ?? null,
        subjectId: event.subjectId ?? null,
        metadata: event.metadata ? (event.metadata as Prisma.InputJsonValue) : undefined,
      }));
      const result = await db.feedbackLoopEvent.createMany({ data: rows, skipDuplicates: true });
      return { inserted: result.count, duplicates: events.length - result.count };
    },

    async listEvents(filter) {
      const rows = await db.feedbackLoopEvent.findMany({
        where: filter?.since ? { occurredAt: { gte: filter.since } } : undefined,
        orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
        take: filter?.limit ?? 20000,
      });
      return rows.map((row) => toStoredEvent(row as EventRow));
    },

    async latestEventOccurredAt() {
      const row = await db.feedbackLoopEvent.findFirst({
        orderBy: { occurredAt: "desc" },
        select: { occurredAt: true },
      });
      return row?.occurredAt ?? null;
    },

    async getCaseByKey(key) {
      const row = await db.feedbackLoopCase.findUnique({
        where: {
          signedInId_step_attemptId: {
            signedInId: key.signedInId,
            step: key.step,
            attemptId: key.attemptId,
          },
        },
      });
      return row ? toCaseRecord(row) : null;
    },

    async getCaseById(id) {
      const row = await db.feedbackLoopCase.findUnique({ where: { id } });
      return row ? toCaseRecord(row) : null;
    },

    async createCase(input) {
      const row = await db.feedbackLoopCase.create({ data: input });
      return toCaseRecord(row);
    },

    async updateCase(id, patch) {
      const row = await db.feedbackLoopCase.update({ where: { id }, data: patch });
      return toCaseRecord(row);
    },

    async listCases(filter) {
      const rows = await db.feedbackLoopCase.findMany({
        where: filter?.stages?.length ? { stage: { in: [...filter.stages] } } : undefined,
        orderBy: [{ flaggedAt: "asc" }, { id: "asc" }],
        take: filter?.limit ?? 100,
      });
      return rows.map(toCaseRecord);
    },

    async addTransition(input) {
      await db.feedbackLoopTransition.create({
        data: {
          caseId: input.caseId,
          fromStage: input.fromStage,
          toStage: input.toStage,
          reason: input.reason ?? null,
          actor: input.actor ?? "system",
          createdAt: input.createdAt,
        },
      });
    },

    async listTransitions(caseId) {
      return db.feedbackLoopTransition.findMany({ where: { caseId }, orderBy: { createdAt: "asc" } });
    },

    async recordEmail(input) {
      const row = await db.feedbackLoopEmail.create({ data: input });
      return {
        ...row,
        status: row.status === "sent" ? "sent" : row.status === "failed" ? "failed" : "suppressed_test",
      };
    },

    async countEmailsByStatus(status) {
      return db.feedbackLoopEmail.count({ where: { status } });
    },

    async findOpenContactedCase({ signedInId, step, excludeCaseId }) {
      const row = await db.feedbackLoopCase.findFirst({
        where: {
          signedInId,
          step,
          id: { not: excludeCaseId },
          emailedAt: { not: null },
          stage: { not: "CLOSED" },
        },
        orderBy: { emailedAt: "desc" },
      });
      return row ? toCaseRecord(row) : null;
    },

    async isOptedOut(email) {
      const row = await db.feedbackLoopOptOut.findUnique({
        where: { email: email.trim().toLowerCase() },
        select: { email: true },
      });
      return Boolean(row);
    },

    async recordOptOut(email, reason) {
      const normalized = email.trim().toLowerCase();
      await db.feedbackLoopOptOut.upsert({
        where: { email: normalized },
        create: { email: normalized, reason: reason ?? null },
        update: { reason: reason ?? null },
      });
    },

    async getState() {
      const row = await db.feedbackLoopState.findUnique({ where: { id: "singleton" } });
      if (!row) return null;
      return {
        ...row,
        mode: row.mode === "live" ? "live" : "test",
        lastStatus: row.lastStatus === "ok" || row.lastStatus === "failed" ? row.lastStatus : null,
      };
    },

    async saveState(state) {
      const data = {
        mode: state.mode,
        lastCheckAt: state.lastCheckAt,
        nextCheckAt: state.nextCheckAt,
        lastStatus: state.lastStatus,
        lastError: state.lastError,
        watermark: state.watermark,
        consecutiveFailures: state.consecutiveFailures,
        lastAlertAt: state.lastAlertAt,
        approvalAt: state.approvalAt,
        approvedBy: state.approvedBy,
      };
      const row = await db.feedbackLoopState.upsert({
        where: { id: "singleton" },
        create: { id: "singleton", ...data },
        update: data,
      });
      return {
        ...row,
        mode: row.mode === "live" ? "live" : "test",
        lastStatus: row.lastStatus === "ok" || row.lastStatus === "failed" ? row.lastStatus : null,
      };
    },

    async recordAlert(alert) {
      const row = await db.feedbackLoopAlert.create({ data: alert });
      return { ...row, kind: row.kind === "check_failed" ? ("check_failed" as const) : ("check_behind" as const) };
    },

    async listAlerts(limit) {
      const rows = await db.feedbackLoopAlert.findMany({ orderBy: { createdAt: "desc" }, take: limit });
      return rows.map((row) => ({
        ...row,
        kind: row.kind === "check_failed" ? ("check_failed" as const) : ("check_behind" as const),
      }));
    },

    async findVerifiedUserBySignedInId(signedInId) {
      const normalized = signedInId.trim().toLowerCase();
      if (!isSignedInId(normalized)) return null;
      try {
        const user = await db.user.findUnique({
          where: { authSubject: normalized },
          select: { id: true, email: true },
        });
        return user ?? null;
      } catch {
        return null;
      }
    },

    async upsertReleaseProof(input) {
      return db.feedbackLoopReleaseProof.upsert({
        where: {
          step_releaseVersion_fixProposalRef: {
            step: input.step,
            releaseVersion: input.releaseVersion,
            fixProposalRef: input.fixProposalRef,
          },
        },
        create: {
          step: input.step,
          releaseVersion: input.releaseVersion,
          fixProposalRef: input.fixProposalRef,
          verified: input.verified,
          method: input.method,
          evidence: input.evidence ?? null,
          testAccount: input.testAccount,
          checkedAt: input.checkedAt,
        },
        update: {
          verified: input.verified,
          method: input.method,
          evidence: input.evidence ?? null,
          testAccount: input.testAccount,
          checkedAt: input.checkedAt,
        },
      });
    },

    async findValidReleaseProof({ step, releaseVersion, fixProposalRef }) {
      const row = await db.feedbackLoopReleaseProof.findUnique({
        where: {
          step_releaseVersion_fixProposalRef: { step, releaseVersion, fixProposalRef },
        },
      });
      if (!row || !row.verified || row.method !== "live_action") return null;
      return row;
    },

    async countValidReleaseProofs() {
      return db.feedbackLoopReleaseProof.count({ where: { verified: true, method: "live_action" } });
    },

    async getNoticeByKey({ personKey, issueKey, releaseVersion }) {
      const row = await db.feedbackLoopNotice.findUnique({
        where: {
          personKey_issueKey_releaseVersion: { personKey, issueKey, releaseVersion },
        },
      });
      return row ? toNoticeRecord(row) : null;
    },

    async createNotice(input) {
      const row = await db.feedbackLoopNotice.create({
        data: {
          personKey: input.personKey,
          issueKey: input.issueKey,
          releaseVersion: input.releaseVersion,
          caseId: input.caseId,
          status: input.status,
          to: input.to,
          subject: input.subject,
          body: input.body,
          mailbox: input.mailbox ?? null,
          messageId: input.messageId ?? null,
          threadId: input.threadId ?? null,
          rfcMessageId: input.rfcMessageId ?? null,
          inOriginalThread: input.inOriginalThread ?? false,
          error: input.error ?? null,
          sentAt: input.sentAt ?? null,
        },
      });
      return toNoticeRecord(row);
    },

    async updateNotice(id, patch) {
      const row = await db.feedbackLoopNotice.update({ where: { id }, data: patch });
      return toNoticeRecord(row);
    },

    async listNotices(filter) {
      const rows = await db.feedbackLoopNotice.findMany({
        where: filter?.status ? { status: filter.status } : undefined,
        orderBy: { createdAt: "desc" },
        take: filter?.limit ?? 100,
      });
      return rows.map(toNoticeRecord);
    },

    async countNoticesByStatus(status) {
      return db.feedbackLoopNotice.count({ where: { status } });
    },

    async insertReplyIfNew(input) {
      try {
        const row = await db.feedbackLoopReply.create({
          data: {
            caseId: input.caseId,
            threadId: input.threadId,
            messageId: input.messageId,
            fromEmail: input.fromEmail ?? null,
            body: input.body,
            classification: input.classification,
            releaseVersion: input.releaseVersion ?? null,
            createdAt: input.createdAt ?? new Date(),
          },
        });
        return { inserted: true, reply: toReplyRecord(row) };
      } catch (error) {
        if ((error as { code?: string } | null)?.code === "P2002") {
          return { inserted: false, reply: null };
        }
        throw error;
      }
    },

    async listRepliesByCase(caseId) {
      const rows = await db.feedbackLoopReply.findMany({
        where: { caseId },
        orderBy: { createdAt: "asc" },
      });
      return rows.map(toReplyRecord);
    },
  };
}

type NoticeRow = Omit<FeedbackLoopNoticeRecord, "status"> & { status: string };
type ReplyRow = Omit<FeedbackLoopReplyRecord, "classification"> & { classification: string };

function toNoticeRecord(row: NoticeRow): FeedbackLoopNoticeRecord {
  return {
    ...row,
    status: row.status === "sent" ? "sent" : row.status === "failed" ? "failed" : "draft",
  };
}

function toReplyRecord(row: ReplyRow): FeedbackLoopReplyRecord {
  const allowed: ReplyClassification[] = ["still_broken", "unrelated", "uncertain", "acknowledged"];
  return {
    ...row,
    classification: allowed.includes(row.classification as ReplyClassification)
      ? (row.classification as ReplyClassification)
      : "uncertain",
  };
}
