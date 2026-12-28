import { FEEDBACK_LOOP_DEFAULTS } from "./rules";
import type { FeedbackLoopMode } from "./types";

/** Everything starts in test mode unless explicitly switched to live. */
export function resolveFeedbackLoopMode(
  explicit?: FeedbackLoopMode,
  env: Record<string, string | undefined> = process.env,
): FeedbackLoopMode {
  if (explicit) return explicit;
  return env.FEEDBACK_LOOP_MODE?.trim().toLowerCase() === "live" ? "live" : "test";
}

export function resolveNormalPauseMs(
  env: Record<string, string | undefined> = process.env,
): number {
  const hours = Number.parseFloat(env.FEEDBACK_LOOP_PAUSE_HOURS ?? "");
  if (!Number.isFinite(hours) || hours < 1 || hours > 24 * 30) {
    return FEEDBACK_LOOP_DEFAULTS.normalPauseMs;
  }
  return Math.round(hours * 60 * 60 * 1000);
}

export function resolveCheckIntervalMs(
  env: Record<string, string | undefined> = process.env,
): number {
  const minutes = Number.parseFloat(env.FEEDBACK_LOOP_CHECK_MINUTES ?? "");
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60) {
    return FEEDBACK_LOOP_DEFAULTS.checkIntervalMs;
  }
  return Math.round(minutes * 60 * 1000);
}

/** Only these verified addresses may receive first emails / fix notices. Empty = nobody. */
export function resolveAllowedRecipients(
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const raw = env.FEEDBACK_LOOP_ALLOWED_RECIPIENTS ?? "";
  return new Set(
    raw
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter((value) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)),
  );
}

export function resolveLookbackMs(env: Record<string, string | undefined> = process.env): number {
  const days = Number.parseFloat(env.FEEDBACK_LOOP_LOOKBACK_DAYS ?? "");
  if (!Number.isFinite(days) || days < 1 || days > 365) return FEEDBACK_LOOP_DEFAULTS.lookbackMs;
  return Math.round(days * 24 * 60 * 60 * 1000);
}

export function resolveSendWindowMs(
  env: Record<string, string | undefined> = process.env,
): number {
  const minutes = Number.parseFloat(env.FEEDBACK_LOOP_SEND_WINDOW_MINUTES ?? "");
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60) {
    return FEEDBACK_LOOP_DEFAULTS.sendWindowMs;
  }
  return Math.round(minutes * 60 * 1000);
}

export function resolveSchedulerEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const flag = env.FEEDBACK_LOOP_SCHEDULER_ENABLED?.trim();
  if (flag === "0" || flag === "false") return false;
  return true;
}

export function getAppVersion(env: Record<string, string | undefined> = process.env): string {
  const version =
    env.APP_VERSION?.trim() ||
    env.NEXT_PUBLIC_APP_VERSION?.trim() ||
    env.CF_VERSION_METADATA?.trim() ||
    env.GITHUB_SHA?.trim() ||
    "";
  return version ? version.slice(0, 64) : "unknown";
}
