import { FEEDBACK_LOOP_DEFAULTS } from "./rules";
import { resolveFeedbackLoopMode } from "./config";
import { toCaseView } from "./runCheck";
import type { FeedbackLoopStore } from "./store";
import type { FeedbackLoopMode, FeedbackLoopStage, FeedbackLoopStatus } from "./types";
import { FEEDBACK_LOOP_STAGES, OPEN_FEEDBACK_LOOP_STAGES } from "./types";

export interface StatusOptions {
  store: FeedbackLoopStore;
  mode?: FeedbackLoopMode;
  now?: Date;
  behindGraceMs?: number;
  env?: Record<string, string | undefined>;
}

/** Status view: mode, counts, one case, sent-email count, next check time, alerts. */
export async function getFeedbackLoopStatus(options: StatusOptions): Promise<FeedbackLoopStatus> {
  const { store } = options;
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  const mode = resolveFeedbackLoopMode(options.mode, env);
  const behindGraceMs = options.behindGraceMs ?? FEEDBACK_LOOP_DEFAULTS.behindGraceMs;

  const [state, allCases, sentEmails, recentAlerts, openFlagged, validProofs, sentNotices, draftNotices] = await Promise.all([
    store.getState(),
    store.listCases({ limit: 5000 }),
    store.countEmailsByStatus("sent"),
    store.listAlerts(5),
    store.listCases({ stages: OPEN_FEEDBACK_LOOP_STAGES, limit: 1 }),
    store.countValidReleaseProofs(),
    store.countNoticesByStatus("sent"),
    store.countNoticesByStatus("draft"),
  ]);

  const counts = Object.fromEntries(FEEDBACK_LOOP_STAGES.map((stage) => [stage, 0])) as Record<
    FeedbackLoopStage,
    number
  >;
  for (const record of allCases) {
    counts[record.stage] = (counts[record.stage] ?? 0) + 1;
  }
  const openCaseCount = allCases.filter((record) => record.stage !== "CLOSED").length;

  const nextCheckAt = state?.nextCheckAt ?? null;
  const overdue = Boolean(
    nextCheckAt && now.getTime() > nextCheckAt.getTime() + behindGraceMs,
  );
  const elapsedMinutes = state?.lastCheckAt
    ? Math.max(0, Math.round((now.getTime() - state.lastCheckAt.getTime()) / 60000))
    : 0;
  const skipped = allCases.filter(
    (record) =>
      record.stage === "CLOSED" &&
      (record.closeReason === "already_finished" || record.closeReason === "send_window_expired"),
  ).length;
  const held = allCases.filter(
    (record) => record.stage !== "CLOSED" && record.holdReason !== null,
  ).length;
  const affected = allCases.filter((record) => record.fixNoticeRelease !== null).length;
  const reopened = allCases.reduce((total, record) => total + (record.reopenCount ?? 0), 0);

  return {
    mode,
    state: {
      lastCheckAt: state?.lastCheckAt?.toISOString() ?? null,
      nextCheckAt: nextCheckAt?.toISOString() ?? null,
      lastStatus: state?.lastStatus ?? null,
      lastError: state?.lastError ?? null,
      consecutiveFailures: state?.consecutiveFailures ?? 0,
      overdue,
    },
    counts,
    emailsSent: sentEmails,
    elapsedMinutes,
    sent: sentEmails,
    skipped,
    held,
    releaseProof: validProofs,
    affected,
    notified: sentNotices,
    reopened,
    drafts: draftNotices,
    approval: {
      approved: Boolean(state?.approvalAt),
      approvedAt: state?.approvalAt?.toISOString() ?? null,
      approvedBy: state?.approvedBy ?? null,
    },
    openCases: openCaseCount,
    oneCase: openFlagged.length > 0 ? toCaseView(openFlagged[0], mode) : null,
    recentAlerts: recentAlerts.map((alert) => ({
      kind: alert.kind,
      message: alert.message,
      createdAt: alert.createdAt.toISOString(),
    })),
  };
}
