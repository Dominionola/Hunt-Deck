import type { PrismaClient } from "@prisma/client";
import { db } from "../../lib/db";
import { resolveFeedbackLoopMode, resolveSchedulerEnabled } from "./config";
import { createPostHogEventSourceFromEnv } from "./eventSources";
import { runFeedbackLoopCheck, type FeedbackLoopAlert, type RunFeedbackLoopCheckDeps } from "./runCheck";
import { startFeedbackLoopScheduler, type FeedbackLoopScheduler } from "./scheduler";
import { createPrismaFeedbackLoopStore } from "./store";
import { createCaseVerifier, createPrismaAppResultLookup } from "./verification";
import { createGmailMailboxFromEnv } from "./mailbox";
import { sendOpsAlert } from "../ops/opsAlerts";

export interface RuntimeFeedbackLoopOptions {
  db?: PrismaClient;
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
}

/** Production wiring: private app DB, PostHog (optional), Resend, ops alert webhook. */
export function createRuntimeFeedbackLoopDeps(options: RuntimeFeedbackLoopOptions = {}): RunFeedbackLoopCheckDeps {
  const env = options.env ?? process.env;
  const client = options.db ?? db;
  const store = createPrismaFeedbackLoopStore(client);
  const lookup = createPrismaAppResultLookup(client);
  const mode = resolveFeedbackLoopMode(undefined, env);

  return {
    store,
    verifier: createCaseVerifier(lookup),
    analyticsSource: createPostHogEventSourceFromEnv(env, options.fetcher),
    mode,
    env,
    // Gmail OAuth credentials come from the secret manager via env; null until connected.
    mailbox: createGmailMailboxFromEnv(env, options.fetcher),
    alertNotifier: async (alert: FeedbackLoopAlert) => {
      await sendOpsAlert(
        {
          severity: "critical",
          category: "feedback_loop",
          summary: alert.message.slice(0, 200),
          counts: {},
        },
        { fetcher: options.fetcher, webhookUrl: env.OPS_ALERT_WEBHOOK_URL },
      );
    },
  };
}

export async function runScheduledFeedbackLoopCheck(
  options: RuntimeFeedbackLoopOptions = {},
) {
  const deps = createRuntimeFeedbackLoopDeps(options);
  return runFeedbackLoopCheck(deps);
}

export function startRuntimeFeedbackLoopScheduler(
  options: RuntimeFeedbackLoopOptions = {},
): FeedbackLoopScheduler | null {
  const env = options.env ?? process.env;
  if (!resolveSchedulerEnabled(env)) return null;
  const deps = createRuntimeFeedbackLoopDeps(options);
  return startFeedbackLoopScheduler({
    getNextCheckAt: async () => (await deps.store.getState())?.nextCheckAt ?? null,
    runCheck: () => runFeedbackLoopCheck({ ...deps, env }),
  });
}
