import type {
  FeedbackEventInput,
  FeedbackLoopAlertRecord,
  FeedbackLoopCaseRecord,
  FeedbackLoopEmailRecord,
  FeedbackLoopNoticeRecord,
  FeedbackLoopReplyRecord,
  FeedbackLoopStateRecord,
  FeedbackLoopTransitionRecord,
  NewNoticeInput,
  NewReleaseProofInput,
  ReleaseProofRecord,
  StoredFeedbackEvent,
} from "./types";
import { isSignedInId, type VerifiedDirectoryUser } from "./identity";
import type { CasePatch, FeedbackLoopStore, NewCaseInput, NoticePatch, TransitionInput } from "./store";

/**
 * In-memory store for unit tests, replays, and local dry-runs.
 * Production uses createPrismaFeedbackLoopStore against the private app DB.
 */
export function createInMemoryFeedbackLoopStore(options?: { users?: Array<{ id: string; authSubject: string; email: string }> }) {
  const events = new Map<string, StoredFeedbackEvent>();
  const cases = new Map<string, FeedbackLoopCaseRecord>();
  const transitions: FeedbackLoopTransitionRecord[] = [];
  const emails: FeedbackLoopEmailRecord[] = [];
  const alerts: FeedbackLoopAlertRecord[] = [];
  const optOuts = new Map<string, { email: string; reason: string | null; createdAt: Date }>();
  const proofs = new Map<string, ReleaseProofRecord>();
  const notices = new Map<string, FeedbackLoopNoticeRecord>();
  const replies: FeedbackLoopReplyRecord[] = [];
  const users = new Map<string, VerifiedDirectoryUser>();
  for (const user of options?.users ?? []) {
    users.set(user.authSubject.toLowerCase(), { id: user.id, email: user.email });
  }
  let state: FeedbackLoopStateRecord | null = null;
  let sequence = 0;
  const nextId = (prefix: string) => `${prefix}_${++sequence}`;

  const store: FeedbackLoopStore & { seedEvents(inputs: FeedbackEventInput[]): void; setUsers(users: Array<{ id: string; authSubject: string; email: string }>): void } = {
    seedEvents(inputs) {
      for (const input of inputs) {
        events.set(input.eventId, {
          ...input,
          id: nextId("evt"),
          receivedAt: input.receivedAt ?? input.occurredAt,
          appVersion: input.appVersion ?? "unknown",
          source: input.source ?? "app",
          caseId: null,
        });
      }
    },
    setUsers(list) {
      users.clear();
      for (const user of list) users.set(user.authSubject.toLowerCase(), { id: user.id, email: user.email });
    },

    async insertEvents(inputs) {
      let inserted = 0;
      for (const input of inputs) {
        if (events.has(input.eventId)) continue;
        events.set(input.eventId, {
          ...input,
          id: nextId("evt"),
          receivedAt: input.receivedAt ?? new Date(),
          appVersion: input.appVersion ?? "unknown",
          source: input.source ?? "app",
          caseId: null,
        });
        inserted++;
      }
      return { inserted, duplicates: inputs.length - inserted };
    },

    async listEvents(filter) {
      const rows = [...events.values()]
        .filter((event) => !filter?.since || event.occurredAt.getTime() >= filter.since.getTime())
        .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id));
      return rows.slice(0, filter?.limit ?? 20000);
    },

    async latestEventOccurredAt() {
      let latest: Date | null = null;
      for (const event of events.values()) {
        if (!latest || event.occurredAt.getTime() > latest.getTime()) latest = event.occurredAt;
      }
      return latest;
    },

    async getCaseByKey(key) {
      for (const record of cases.values()) {
        if (
          record.signedInId === key.signedInId &&
          record.step === key.step &&
          record.attemptId === key.attemptId
        ) {
          return { ...record };
        }
      }
      return null;
    },

    async getCaseById(id) {
      const record = cases.get(id);
      return record ? { ...record } : null;
    },

    async createCase(input: NewCaseInput) {
      const now = new Date();
      const record: FeedbackLoopCaseRecord = {
        id: nextId("case"),
        signedInId: input.signedInId,
        userId: input.userId,
        verifiedEmail: input.verifiedEmail,
        identityStatus: input.identityStatus,
        step: input.step,
        attemptId: input.attemptId,
        subjectId: input.subjectId,
        stage: input.stage,
        holdReason: input.holdReason,
        reason: input.reason,
        expectedResult: input.expectedResult,
        actualResult: input.actualResult,
        expectedCount: input.expectedCount,
        actualCount: input.actualCount,
        appVersion: input.appVersion,
        evidenceCount: input.evidenceCount,
        firstSignalAt: input.firstSignalAt,
        lastSignalAt: input.lastSignalAt,
        flaggedAt: input.flaggedAt,
        verifiedAt: input.verifiedAt,
        verifiedState: input.verifiedState,
        emailedAt: null,
        mailbox: null,
        messageId: null,
        threadId: null,
        threadVerifiedAt: null,
        correctedAt: null,
        correctionText: null,
        fixProposedAt: null,
        fixProposalRef: null,
        releasedAt: null,
        releaseVersion: null,
        notifiedAt: null,
        fixNoticeMailbox: null,
        fixNoticeMessageId: null,
        fixNoticeThreadId: null,
        fixNoticeAt: null,
        fixNoticeRelease: null,
        reopenedAt: null,
        reopenCount: 0,
        closedAt: null,
        closeReason: null,
        createdAt: input.flaggedAt,
        updatedAt: now,
      };
      cases.set(record.id, record);
      return { ...record };
    },

    async updateCase(id, patch: CasePatch) {
      const existing = cases.get(id);
      if (!existing) throw new Error("Case not found.");
      const updated: FeedbackLoopCaseRecord = { ...existing, ...patch, updatedAt: new Date() };
      cases.set(id, updated);
      return { ...updated };
    },

    async listCases(filter) {
      const rows = [...cases.values()]
        .filter((record) => !filter?.stages?.length || filter.stages.includes(record.stage))
        .sort((a, b) => a.flaggedAt.getTime() - b.flaggedAt.getTime() || a.id.localeCompare(b.id));
      return rows.slice(0, filter?.limit ?? 100).map((record) => ({ ...record }));
    },

    async addTransition(input: TransitionInput) {
      transitions.push({
        id: nextId("tr"),
        caseId: input.caseId,
        fromStage: input.fromStage,
        toStage: input.toStage,
        reason: input.reason ?? null,
        actor: input.actor ?? "system",
        createdAt: input.createdAt,
      });
    },

    async listTransitions(caseId) {
      return transitions.filter((t) => t.caseId === caseId).map((t) => ({ ...t }));
    },

    async recordEmail(input) {
      const record: FeedbackLoopEmailRecord = { ...input, id: nextId("email") };
      emails.push(record);
      return { ...record };
    },

    async countEmailsByStatus(status) {
      return emails.filter((email) => email.status === status).length;
    },

    async findOpenContactedCase({ signedInId, step, excludeCaseId }) {
      const record = [...cases.values()].find(
        (c) =>
          c.signedInId === signedInId &&
          c.step === step &&
          c.id !== excludeCaseId &&
          c.stage !== "CLOSED" &&
          c.emailedAt !== null,
      );
      return record ? { ...record } : null;
    },

    async isOptedOut(email) {
      return optOuts.has(email.trim().toLowerCase());
    },

    async recordOptOut(email, reason) {
      const normalized = email.trim().toLowerCase();
      optOuts.set(normalized, { email: normalized, reason: reason ?? null, createdAt: new Date() });
    },

    async getState() {
      return state ? { ...state } : null;
    },

    async saveState(input) {
      state = { ...input, updatedAt: new Date() };
      return { ...state };
    },

    async recordAlert(alert) {
      const record: FeedbackLoopAlertRecord = { ...alert, id: nextId("alert") };
      alerts.unshift(record);
      return { ...record };
    },

    async listAlerts(limit) {
      return alerts.slice(0, limit).map((alert) => ({ ...alert }));
    },

    async findVerifiedUserBySignedInId(signedInId) {
      const normalized = signedInId.trim().toLowerCase();
      if (!isSignedInId(normalized)) return null;
      return users.get(normalized) ?? null;
    },

    async upsertReleaseProof(input: NewReleaseProofInput) {
      const key = `${input.step}\u0000${input.releaseVersion}\u0000${input.fixProposalRef}`;
      const existing = proofs.get(key);
      const record: ReleaseProofRecord = {
        id: existing?.id ?? nextId("proof"),
        step: input.step,
        releaseVersion: input.releaseVersion,
        fixProposalRef: input.fixProposalRef,
        verified: input.verified,
        method: input.method,
        evidence: input.evidence ?? null,
        testAccount: input.testAccount,
        checkedAt: input.checkedAt,
        createdAt: existing?.createdAt ?? new Date(),
      };
      proofs.set(key, record);
      return { ...record };
    },

    async findValidReleaseProof({ step, releaseVersion, fixProposalRef }) {
      const record = proofs.get(`${step}\u0000${releaseVersion}\u0000${fixProposalRef}`);
      if (!record || !record.verified || record.method !== "live_action") return null;
      return { ...record };
    },

    async countValidReleaseProofs() {
      return [...proofs.values()].filter((proof) => proof.verified && proof.method === "live_action").length;
    },

    async getNoticeByKey({ personKey, issueKey, releaseVersion }) {
      const record = notices.get(`${personKey}\u0000${issueKey}\u0000${releaseVersion}`);
      return record ? { ...record } : null;
    },

    async createNotice(input: NewNoticeInput) {
      const key = `${input.personKey}\u0000${input.issueKey}\u0000${input.releaseVersion}`;
      if (notices.has(key)) throw new Error("Notice already exists for person, issue and release.");
      const record: FeedbackLoopNoticeRecord = {
        id: nextId("notice"),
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
        createdAt: new Date(),
        sentAt: input.sentAt ?? null,
      };
      notices.set(key, record);
      return { ...record };
    },

    async updateNotice(id, patch: NoticePatch) {
      for (const [key, record] of notices) {
        if (record.id === id) {
          const updated = { ...record, ...patch };
          notices.set(key, updated);
          return { ...updated };
        }
      }
      throw new Error("Notice not found.");
    },

    async listNotices(filter) {
      return [...notices.values()]
        .filter((notice) => !filter?.status || notice.status === filter.status)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, filter?.limit ?? 100)
        .map((notice) => ({ ...notice }));
    },

    async countNoticesByStatus(status) {
      return [...notices.values()].filter((notice) => notice.status === status).length;
    },

    async insertReplyIfNew(input) {
      if (replies.some((reply) => reply.caseId === input.caseId && reply.messageId === input.messageId)) {
        return { inserted: false, reply: null };
      }
      const record: FeedbackLoopReplyRecord = {
        ...input,
        id: nextId("reply"),
        createdAt: input.createdAt ?? new Date(),
      };
      replies.push(record);
      return { inserted: true, reply: { ...record } };
    },

    async listRepliesByCase(caseId) {
      return replies.filter((reply) => reply.caseId === caseId).map((reply) => ({ ...reply }));
    },
  };

  return Object.assign(store, {
    dump() {
      return {
        events: [...events.values()],
        cases: [...cases.values()],
        transitions: [...transitions],
        emails: [...emails],
        alerts: [...alerts],
        optOuts: [...optOuts.values()],
        proofs: [...proofs.values()],
        notices: [...notices.values()],
        replies: [...replies],
        state: state ? { ...state } : null,
      };
    },
  });
}

export type InMemoryFeedbackLoopStore = ReturnType<typeof createInMemoryFeedbackLoopStore>;
