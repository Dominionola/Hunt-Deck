import { FEEDBACK_LOOP_DEFAULTS } from "./rules";
import type { CheckSummary } from "./types";

export interface FeedbackLoopSchedulerOptions {
  getNextCheckAt: () => Promise<Date | null>;
  runCheck: () => Promise<CheckSummary>;
  clock?: () => Date;
  tickMs?: number;
  logger?: Pick<Console, "info" | "error">;
}

export interface FeedbackLoopScheduler {
  /** Runs a check right now if one is due (or none has ever run). */
  tick: () => Promise<CheckSummary | null>;
  stop: () => Promise<void>;
}

/**
 * Minute-level tick that starts the background check when its stored
 * nextCheckAt is due. Runs on the always-on Fly worker process; test mode is
 * the default so starting the scheduler never sends email by itself.
 */
export function startFeedbackLoopScheduler(options: FeedbackLoopSchedulerOptions): FeedbackLoopScheduler {
  const clock = options.clock ?? (() => new Date());
  const tickMs = options.tickMs ?? FEEDBACK_LOOP_DEFAULTS.schedulerTickMs;
  const logger = options.logger ?? console;
  let inFlight: Promise<CheckSummary | null> | null = null;
  let stopped = false;

  const tick = async (): Promise<CheckSummary | null> => {
    if (stopped) return null;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const nextCheckAt = await options.getNextCheckAt();
        const now = clock();
        if (nextCheckAt && now.getTime() < nextCheckAt.getTime()) return null;
        logger.info(JSON.stringify({ event: "feedback_loop_check_started", at: now.toISOString() }));
        const summary = await options.runCheck();
        logger.info(
          JSON.stringify({
            event: "feedback_loop_check_finished",
            ok: summary.ok,
            mode: summary.mode,
            newCases: summary.newCases,
            mergedCases: summary.mergedCases,
            heldCases: summary.heldCases,
            emailsSent: summary.emailsSent,
            nextCheckAt: summary.nextCheckAt,
          }),
        );
        return summary;
      } catch (error) {
        logger.error(
          JSON.stringify({
            event: "feedback_loop_check_threw",
            error: error instanceof Error ? error.name : "unknown",
          }),
        );
        return null;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  };

  const timer = setInterval(() => {
    void tick();
  }, tickMs);
  timer.unref?.();
  void tick();

  return {
    tick,
    async stop() {
      stopped = true;
      clearInterval(timer);
      if (inFlight) await inFlight.catch(() => null);
    },
  };
}
