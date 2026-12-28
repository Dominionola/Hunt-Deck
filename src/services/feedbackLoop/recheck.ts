import { stepLabel } from "./draft";
import type { IdentityResult } from "./identity";
import { deterministicRfcMessageId, sentCopyMatches, type FeedbackMailbox } from "./mailbox";
import type { ReleaseInclusionResult, ReleaseLookup } from "./releaseLookup";
import { assertReopenTransition, assertStageTransition, normalizeCloseReason } from "./stateMachine";
import type { FeedbackLoopStore } from "./store";
import type {
  FeedbackLoopCaseRecord,
  FeedbackLoopMode,
  FeedbackLoopNoticeRecord,
  ReplyClassification,
} from "./types";

/**
 * feedback-recheck rules: release inclusion + live-action proof, exact
 * failure/version matching, one-line fix notices, and closed-thread monitoring
 * that reopens the same case when someone reports it still breaks on the
 * release that was supposed to fix it.
 */

export function issueKeyFor(caseRecord: Pick<FeedbackLoopCaseRecord, "step" | "reason">): string {
  return `${caseRecord.step}:${caseRecord.reason}`;
}

const FIX_LINES: Record<string, string> = {
  export_download: "Fixed. Your export now includes every row.",
  apply_job: "Fixed. Your application now submits.",
  tailor_resume: "Fixed. Your resume tailoring now completes.",
  tailor_cover_letter: "Fixed. Your cover letter now completes.",
  save_job: "Fixed. Your saved job now stays saved.",
};

export function buildFixNoticeLine(caseRecord: Pick<FeedbackLoopCaseRecord, "step">): string {
  return FIX_LINES[caseRecord.step] ?? `Fixed. Your ${stepLabel(caseRecord.step)} now works.`;
}

export function fixNoticeSubject(caseRecord: Pick<FeedbackLoopCaseRecord, "step">, inReply: boolean): string {
  return inReply
    ? `Re: About your ${stepLabel(caseRecord.step)}`
    : `Fixed: your ${stepLabel(caseRecord.step)}`;
}

export function rfcMessageIdForNotice(noticeId: string, domain = "huntdeck.app"): string {
  return `<feedback-loop-fix-${noticeId}@${domain}>`;
}

const STILL_BROKEN_PATTERN =
  /\b(still|still broken|still failing|still fails|still doesn'?t work|not fixed|didn'?t fix|doesn'?t work|does not work|same (?:error|issue|problem|bug)|broken again|fails? again|keeps? failing|not working|no luck)\b/i;

const STEP_KEYWORDS: Record<string, RegExp> = {
  export_download: /\b(export|exports|download|csv|excel|spreadsheet|rows?|file)\b/i,
  apply_job: /\b(apply|applying|application|submit|submitted)\b/i,
  tailor_resume: /\b(resume|tailor|tailoring|tailored)\b/i,
  tailor_cover_letter: /\b(cover letter|cover-letter|letter)\b/i,
  save_job: /\b(save|saved|saving|job)\b/i,
};

function normalizeVersion(value: string): string {
  return value.trim().replace(/^v/i, "").toLowerCase();
}

export interface ReplyClassificationResult {
  classification: ReplyClassification;
  reason: string;
}

/**
 * Classify a reply in a closed case's thread:
 * - still_broken only when it says it still breaks and refers to this release
 *   (or names no other version) and does not point at an unrelated step.
 * - unrelated when it names a different version or a different issue area.
 */
export function classifyStillBrokenReply(input: {
  body: string;
  releaseVersion: string | null;
  step: string;
}): ReplyClassificationResult {
  const body = input.body.trim();
  if (!body) return { classification: "uncertain", reason: "empty_reply" };
  if (!STILL_BROKEN_PATTERN.test(body)) {
    return { classification: "acknowledged", reason: "no_still_broken_signal" };
  }

  const release = input.releaseVersion ? normalizeVersion(input.releaseVersion) : null;
  const versionTokens = [...body.matchAll(/\bv?(\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?)\b/gi)].map((m) =>
    normalizeVersion(m[1]),
  );
  if (release && versionTokens.length > 0 && !versionTokens.includes(release)) {
    return { classification: "unrelated", reason: "different_release_version" };
  }
  if (!release) {
    return { classification: "uncertain", reason: "missing_release_version" };
  }

  const ownKeyword = STEP_KEYWORDS[input.step];
  const mentionsOwn = ownKeyword ? ownKeyword.test(body) : false;
  const mentionsOther = Object.entries(STEP_KEYWORDS)
    .filter(([step]) => step !== input.step)
    .some(([, pattern]) => pattern.test(body));
  if (mentionsOther && !mentionsOwn) {
    return { classification: "unrelated", reason: "different_issue_area" };
  }
  return { classification: "still_broken", reason: "still_broken_on_release" };
}

export interface RecheckOptions {
  store: FeedbackLoopStore;
  mailbox: FeedbackMailbox | null;
  releaseLookup: ReleaseLookup;
  mode: FeedbackLoopMode;
  now: Date;
  approvalAt: Date | null;
  allowedRecipients: Set<string>;
  sendWindowMs: number;
  verifyIdentity: (signedInId: string) => Promise<IdentityResult>;
}

export interface RecheckResult {
  releaseProof: number;
  affected: number;
  notified: number;
  reopened: number;
  drafts: number;
  held: number;
}

export const emptyRecheckResult: RecheckResult = {
  releaseProof: 0,
  affected: 0,
  notified: 0,
  reopened: 0,
  drafts: 0,
  held: 0,
};

async function holdCase(store: FeedbackLoopStore, caseRecord: FeedbackLoopCaseRecord, reason: string, patch?: Parameters<FeedbackLoopStore["updateCase"]>[1]) {
  if (caseRecord.stage === "CLOSED") return;
  await store.updateCase(caseRecord.id, { holdReason: reason, ...(patch ?? {}) });
}

async function closeCaseWithReason(
  store: FeedbackLoopStore,
  caseRecord: FeedbackLoopCaseRecord,
  reason: string,
  now: Date,
  patch?: Parameters<FeedbackLoopStore["updateCase"]>[1],
): Promise<boolean> {
  if (caseRecord.stage === "CLOSED") return false;
  const closeReason = normalizeCloseReason(reason);
  assertStageTransition(caseRecord.stage, "CLOSED", { closeReason });
  await store.updateCase(caseRecord.id, {
    stage: "CLOSED",
    holdReason: null,
    closedAt: now,
    closeReason,
    ...(patch ?? {}),
  });
  await store.addTransition({
    caseId: caseRecord.id,
    fromStage: caseRecord.stage,
    toStage: "CLOSED",
    reason: closeReason,
    actor: "system",
    createdAt: now,
  });
  return true;
}

async function ensureDraftNotice(
  options: RecheckOptions,
  input: {
    personKey: string;
    issueKey: string;
    releaseVersion: string;
    caseRecord: FeedbackLoopCaseRecord;
    to: string | null;
    body: string;
    subject: string;
  },
): Promise<{ notice: FeedbackLoopNoticeRecord; created: boolean }> {
  const existing = await options.store.getNoticeByKey({
    personKey: input.personKey,
    issueKey: input.issueKey,
    releaseVersion: input.releaseVersion,
  });
  if (existing) return { notice: existing, created: false };
  const notice = await options.store.createNotice({
    personKey: input.personKey,
    issueKey: input.issueKey,
    releaseVersion: input.releaseVersion,
    caseId: input.caseRecord.id,
    status: "draft",
    to: input.to,
    subject: input.subject,
    body: input.body,
  });
  return { notice, created: true };
}

async function attachNoticeAndClose(
  store: FeedbackLoopStore,
  caseRecord: FeedbackLoopCaseRecord,
  notice: FeedbackLoopNoticeRecord,
  now: Date,
): Promise<void> {
  const current = await store.getCaseById(caseRecord.id);
  if (!current || current.stage === "CLOSED") return;
  const link = {
    fixNoticeMailbox: notice.mailbox,
    fixNoticeMessageId: notice.messageId,
    fixNoticeThreadId: notice.threadId,
    fixNoticeAt: notice.sentAt ?? now,
    fixNoticeRelease: notice.releaseVersion,
    holdReason: null,
  };
  if (current.stage === "RELEASED") {
    assertStageTransition("RELEASED", "NOTIFIED");
    await store.updateCase(current.id, {
      ...link,
      stage: "NOTIFIED",
      notifiedAt: notice.sentAt ?? now,
    });
    await store.addTransition({
      caseId: current.id,
      fromStage: "RELEASED",
      toStage: "NOTIFIED",
      reason: "fix_release_notified",
      actor: "system",
      createdAt: now,
    });
    await closeCaseWithReason(store, { ...current, stage: "NOTIFIED" }, "fix_released_notified", now);
    return;
  }
  await closeCaseWithReason(store, current, "fix_released_notified", now, link);
}

async function sendFixNotice(
  options: RecheckOptions,
  group: FeedbackLoopCaseRecord[],
  input: {
    personKey: string;
    issueKey: string;
    releaseVersion: string;
    email: string;
    proofCheckedAt: Date;
    notice: FeedbackLoopNoticeRecord;
  },
): Promise<{ sent: boolean; notified: number; draftOnly: boolean; heldReason: string; error?: string }> {
  const { store, mailbox, now, approvalAt, allowedRecipients, sendWindowMs } = options;
  if (!mailbox) return { sent: false, notified: 0, draftOnly: true, heldReason: "mailbox_unavailable" };
  if (!approvalAt) return { sent: false, notified: 0, draftOnly: true, heldReason: "awaiting_approval" };
  if (now.getTime() - input.proofCheckedAt.getTime() > sendWindowMs) {
    return { sent: false, notified: 0, draftOnly: true, heldReason: "fix_notice_drafted" };
  }
  if (input.notice.status === "draft") {
    return { sent: false, notified: 0, draftOnly: true, heldReason: "fix_notice_drafted" };
  }
  if (!allowedRecipients.has(input.email.toLowerCase())) {
    return { sent: false, notified: 0, draftOnly: true, heldReason: "recipient_not_allowed" };
  }
  if (await store.isOptedOut(input.email)) {
    return { sent: false, notified: 0, draftOnly: true, heldReason: "opted_out" };
  }

  // Prefer the original email thread; otherwise send a standalone one-line notice.
  const threadCase = group.find((c) => Boolean(c.threadId)) ?? null;
  const body = buildFixNoticeLine(group[0]);
  const inOriginalThread = Boolean(threadCase?.threadId);
  const subject = fixNoticeSubject(group[0], inOriginalThread);
  const rfcMessageId = input.notice.rfcMessageId ?? rfcMessageIdForNotice(input.notice.id);
  let notice = input.notice;
  if (notice.rfcMessageId !== rfcMessageId || notice.subject !== subject || notice.body !== body || notice.to !== input.email || notice.status !== "failed") {
    notice = await store.updateNotice(notice.id, { rfcMessageId, subject, body, to: input.email, status: "failed", error: null });
  }

  let sentRef: { mailbox: string; messageId: string; threadId: string } | null = null;
  try {
    sentRef = await mailbox.findSentByRfcMessageId(rfcMessageId);
  } catch {
    await store.updateNotice(notice.id, { status: "failed", error: "sent_lookup_failed" });
    return { sent: false, notified: 0, draftOnly: false, heldReason: "mailbox_unavailable" };
  }
  let wasAlreadySent = Boolean(sentRef);
  if (!sentRef) {
    try {
      sentRef = await mailbox.sendMessage({
        to: input.email,
        subject,
        body,
        rfcMessageId,
        threadId: threadCase?.threadId ?? undefined,
        inReplyTo: threadCase ? deterministicRfcMessageId(threadCase.id) : undefined,
      });
    } catch (error) {
      try {
        sentRef = await mailbox.findSentByRfcMessageId(rfcMessageId);
      } catch {
        sentRef = null;
      }
      if (!sentRef) {
        await store.updateNotice(notice.id, {
          status: "failed",
          error: error instanceof Error ? error.message.slice(0, 200) : "send_failed",
        });
        return { sent: false, notified: 0, draftOnly: false, heldReason: "send_failed" };
      }
      wasAlreadySent = true;
    }
  }

  let copy = null;
  try {
    copy = await mailbox.getSentMessage(sentRef.messageId);
  } catch {
    copy = null;
  }
  const matches = sentCopyMatches(copy, { to: input.email, subject, body });
  let threadStatus = null;
  try {
    threadStatus = await mailbox.checkThread(sentRef.threadId, sentRef.messageId);
  } catch {
    threadStatus = null;
  }
  if (!matches || !threadStatus?.readable) {
    await store.updateNotice(notice.id, {
      status: "failed",
      error: matches ? "thread_unverified" : "sent_copy_unverified",
      mailbox: sentRef.mailbox,
      messageId: sentRef.messageId,
      threadId: sentRef.threadId,
      rfcMessageId,
      inOriginalThread,
    });
    for (const c of group) {
      await holdCase(store, c, "sent_copy_unverified", {
        fixNoticeMailbox: sentRef.mailbox,
        fixNoticeMessageId: sentRef.messageId,
        fixNoticeThreadId: sentRef.threadId,
        fixNoticeRelease: input.releaseVersion,
      });
    }
    return { sent: false, notified: 0, draftOnly: false, heldReason: "sent_copy_unverified", error: "sent_copy_unverified" };
  }

  notice = await store.updateNotice(notice.id, {
    status: "sent",
    to: input.email,
    subject,
    body,
    mailbox: sentRef.mailbox,
    messageId: sentRef.messageId,
    threadId: sentRef.threadId,
    rfcMessageId,
    inOriginalThread,
    error: null,
    sentAt: now,
  });
  for (const c of group) {
    await attachNoticeAndClose(store, c, notice, now);
  }
  return {
    sent: true,
    notified: wasAlreadySent ? 0 : 1,
    draftOnly: false,
    heldReason: "",
  };
}

async function processReleasedCases(options: RecheckOptions, result: RecheckResult): Promise<void> {
  const { store, releaseLookup, now } = options;
  const all = await store.listCases({ limit: 5000 });
  const released = all.filter((c) => c.stage === "RELEASED");
  const verifiedReleaseKeys = new Set<string>();

  for (const source of released) {
    if (!source.fixProposalRef || !source.releaseVersion) {
      await holdCase(store, source, "release_unverified");
      result.held++;
      continue;
    }

    let inclusion: ReleaseInclusionResult;
    try {
      inclusion = await releaseLookup.checkIncluded({
        fixProposalRef: source.fixProposalRef,
        releaseVersion: source.releaseVersion,
      });
    } catch {
      inclusion = { ok: false, merged: false, includedInRelease: false, detail: "release_lookup_error" };
    }
    if (!inclusion.ok || !inclusion.merged || !inclusion.includedInRelease) {
      await holdCase(store, source, "release_unverified");
      result.held++;
      continue;
    }

    const proof = await store.findValidReleaseProof({
      step: source.step,
      releaseVersion: source.releaseVersion,
      fixProposalRef: source.fixProposalRef,
    });
    if (!proof || !proof.verified || proof.method !== "live_action" || proof.testAccount.trim().length === 0) {
      await holdCase(store, source, "live_verification_missing");
      result.held++;
      continue;
    }

    const releaseKey = `${source.step}\u0000${source.releaseVersion}\u0000${source.fixProposalRef}`;
    if (!verifiedReleaseKeys.has(releaseKey)) {
      verifiedReleaseKeys.add(releaseKey);
      result.releaseProof++;
    }

    const issueKey = issueKeyFor(source);
    const sourceVersion = (source.appVersion ?? "").trim();
    if (!sourceVersion || sourceVersion === "unknown") {
      await holdCase(store, source, "uncertain_match");
      const draft = await ensureDraftNotice(options, {
        personKey: source.signedInId,
        issueKey,
        releaseVersion: source.releaseVersion,
        caseRecord: source,
        to: source.verifiedEmail,
        body: buildFixNoticeLine(source),
        subject: fixNoticeSubject(source, false),
      });
      if (draft.created) result.drafts++;
      result.held++;
      continue;
    }

    // Match exact failure + affected version; hold uncertain versions separately.
    const exact: FeedbackLoopCaseRecord[] = [];
    for (const candidate of all) {
      if (candidate.stage === "CLOSED") continue;
      if (candidate.id === source.id) {
        exact.push(candidate);
        continue;
      }
      if (issueKeyFor(candidate) !== issueKey) continue; // separate unrelated failure
      const version = (candidate.appVersion ?? "").trim();
      if (!version || version === "unknown") {
        await holdCase(store, candidate, "uncertain_match");
        const draft = await ensureDraftNotice(options, {
          personKey: candidate.signedInId,
          issueKey,
          releaseVersion: source.releaseVersion,
          caseRecord: candidate,
          to: candidate.verifiedEmail,
          body: buildFixNoticeLine(candidate),
          subject: fixNoticeSubject(candidate, false),
        });
        if (draft.created) result.drafts++;
        result.held++;
        continue;
      }
      if (version !== sourceVersion) continue; // different version -> separate
      if (candidate.appVersion === source.releaseVersion) continue; // already on fixed release
      exact.push(candidate);
    }

    if (!exact.some((c) => c.id === source.id)) exact.push(source);

    // Group by person: one notice per person, issue and release.
    const groups = new Map<string, FeedbackLoopCaseRecord[]>();
    for (const c of exact) {
      const list = groups.get(c.signedInId);
      if (list) list.push(c);
      else groups.set(c.signedInId, [c]);
    }

    for (const [personKey, group] of groups) {
      result.affected += group.length;
      for (const c of group) {
        await store.updateCase(c.id, { fixNoticeRelease: source.releaseVersion });
      }
      const representative = group.find((c) => c.id === source.id) ?? group[0];

      const existing = await store.getNoticeByKey({
        personKey,
        issueKey,
        releaseVersion: source.releaseVersion,
      });
      if (existing?.status === "sent") {
        for (const c of group) await attachNoticeAndClose(store, c, existing, now);
        continue;
      }

      const identity = await options.verifyIdentity(personKey);
      if (!identity.matched) {
        const draft = await ensureDraftNotice(options, {
          personKey,
          issueKey,
          releaseVersion: source.releaseVersion,
          caseRecord: representative,
          to: null,
          body: buildFixNoticeLine(representative),
          subject: fixNoticeSubject(representative, false),
        });
        if (draft.created) result.drafts++;
        for (const c of group) await holdCase(store, c, "identity_unmatched");
        result.held += group.length;
        continue;
      }

      // Version recheck + permission/opt-out are checked again right before send.
      const versionsOk = group.every(
        (c) => (c.appVersion ?? "").trim() === sourceVersion && c.appVersion !== source.releaseVersion,
      );
      if (!versionsOk) {
        const draft = await ensureDraftNotice(options, {
          personKey,
          issueKey,
          releaseVersion: source.releaseVersion,
          caseRecord: representative,
          to: identity.email,
          body: buildFixNoticeLine(representative),
          subject: fixNoticeSubject(representative, false),
        });
        if (draft.created) result.drafts++;
        for (const c of group) await holdCase(store, c, "uncertain_match");
        result.held += group.length;
        continue;
      }

      // Ineligible / uncertain recipients get a draft for the operator (never sent).
      const ineligibleReason = options.mode !== "live"
        ? "fix_notice_drafted"
        : !options.approvalAt
        ? "awaiting_approval"
        : !options.mailbox
          ? "mailbox_unavailable"
          : !options.allowedRecipients.has(identity.email.toLowerCase())
            ? "recipient_not_allowed"
            : (await store.isOptedOut(identity.email))
              ? "opted_out"
              : existing?.status === "draft"
                ? "fix_notice_drafted"
                : now.getTime() - proof.checkedAt.getTime() > options.sendWindowMs
                  ? "fix_notice_drafted"
                  : null;

      if (ineligibleReason) {
        const draft = await ensureDraftNotice(options, {
          personKey,
          issueKey,
          releaseVersion: source.releaseVersion,
          caseRecord: representative,
          to: identity.email,
          body: buildFixNoticeLine(representative),
          subject: fixNoticeSubject(representative, Boolean(representative.threadId)),
        });
        if (draft.created) result.drafts++;
        for (const c of group) await holdCase(store, c, ineligibleReason);
        result.held += group.length;
        continue;
      }

      // Eligible: create/update the notice row, send once, verify copy/thread, close cases.
      let notice = existing;
      if (!notice) {
        notice = await store.createNotice({
          personKey,
          issueKey,
          releaseVersion: source.releaseVersion,
          caseId: representative.id,
          status: "failed", // pending attempt; becomes sent on verification
          to: identity.email,
          subject: fixNoticeSubject(representative, Boolean(representative.threadId)),
          body: buildFixNoticeLine(representative),
          inOriginalThread: Boolean(representative.threadId),
        });
      }
      if (notice.status === "draft") {
        // An operator draft is not auto-sent.
        for (const c of group) await holdCase(store, c, "fix_notice_drafted");
        result.held += group.length;
        continue;
      }

      const sendResult = await sendFixNotice(options, group, {
        personKey,
        issueKey,
        releaseVersion: source.releaseVersion,
        email: identity.email,
        proofCheckedAt: proof.checkedAt,
        notice,
      });
      if (sendResult.sent) {
        result.notified += sendResult.notified;
      } else {
        result.held += group.length;
        for (const c of group) await holdCase(store, c, sendResult.heldReason || "send_failed");
      }
    }
  }
}

/** Keep checking closed threads; reopen the same case on a fresh still-broken reply. */
export async function monitorClosedThreads(
  options: Pick<RecheckOptions, "store" | "mailbox" | "now">,
): Promise<{ reopened: number; checked: number }> {
  const { store, mailbox, now } = options;
  if (!mailbox) return { reopened: 0, checked: 0 };
  const closed = await store.listCases({ stages: ["CLOSED"], limit: 500 });
  let reopened = 0;
  let checked = 0;

  for (const caseRecord of closed) {
    const threadId = caseRecord.fixNoticeThreadId ?? caseRecord.threadId;
    const sentId = caseRecord.fixNoticeMessageId ?? caseRecord.messageId;
    if (!threadId) continue;
    let threadStatus;
    try {
      threadStatus = await mailbox.checkThread(threadId, sentId ?? "");
    } catch {
      continue;
    }
    if (!threadStatus.readable) continue;
    checked++;
    const ownIds = new Set(
      [caseRecord.messageId, caseRecord.fixNoticeMessageId].filter((v): v is string => Boolean(v)),
    );
    for (const message of threadStatus.messages) {
      if (ownIds.has(message.messageId)) continue;
      const releaseVersion = caseRecord.fixNoticeRelease ?? caseRecord.releaseVersion ?? null;
      const classified = classifyStillBrokenReply({
        body: message.body,
        releaseVersion,
        step: caseRecord.step,
      });
      const inserted = await store.insertReplyIfNew({
        caseId: caseRecord.id,
        threadId,
        messageId: message.messageId,
        fromEmail: message.from || null,
        body: message.body,
        classification: classified.classification,
        releaseVersion,
        createdAt: now,
      });
      if (!inserted.inserted) continue;
      if (classified.classification !== "still_broken") continue;

      const current = await store.getCaseById(caseRecord.id);
      if (!current || current.stage !== "CLOSED") continue;
      // Reopen the same case (same issue/step/thread links) for a new fix.
      const transitionFrom = current.stage;
      assertReopenTransition(transitionFrom, "CORRECTED");
      await store.updateCase(current.id, {
        stage: "CORRECTED",
        holdReason: null,
        reopenedAt: now,
        reopenCount: current.reopenCount + 1,
        closedAt: null,
        closeReason: null,
        fixProposalRef: null,
        fixProposedAt: null,
        releasedAt: null,
        releaseVersion: null,
        notifiedAt: null,
      });
      await store.addTransition({
        caseId: current.id,
        fromStage: transitionFrom,
        toStage: "CORRECTED",
        reason: `reopened_still_broken_on_${releaseVersion ?? "release"}`,
        actor: "system",
        createdAt: now,
      });
      reopened++;
    }
  }
  return { reopened, checked };
}

export async function runFeedbackRecheck(options: RecheckOptions): Promise<RecheckResult> {
  const result: RecheckResult = { ...emptyRecheckResult };
  await processReleasedCases(options, result);
  if (options.mode === "live") {
    const monitoring = await monitorClosedThreads(options);
    result.reopened += monitoring.reopened;
  }
  return result;
}
