/// <reference types="@cloudflare/workers-types" />

import openNextWorker from "./.open-next/worker.js";

export default {
  ...openNextWorker,
  async scheduled(
    event: ScheduledEvent,
    env: CloudflareEnv,
    ctx: ExecutionContext
  ) {
    const runCronPost = (path: string, label: string, body?: Record<string, unknown>) =>
      ctx.waitUntil(
        fetch(new URL(path, env.SITE_URL).toString(), {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.CRON_SECRET}`,
            "Content-Type": "application/json",
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }).then((res) => {
          if (!res.ok) {
            console.error(`${label} cron failed: ${res.status} ${res.statusText}`);
          }
        }).catch((err) => {
          console.error(`${label} cron error:`, err);
        })
      );

    // Handle weekly digest cron (every Monday at 9 AM UTC)
    if (event.cron === "0 9 * * 1") {
      runCronPost("/api/notifications/weekly-digest/cron", "Weekly digest");
    }

    // Handle bounded job ingestion cron (Mon, Wed, Fri at 6 AM UTC)
    if (event.cron === "0 6 * * 1,3,5") {
      runCronPost("/api/jobs/ingestion/cron", "Job ingestion", {
        maxSources: 3,
        maxJobsPerSource: 40,
      });
    }

    // Feedback loop background check every 10 minutes (feedback-guess + feedback-recheck).
    if (event.cron === "*/10 * * * *") {
      runCronPost("/api/feedback-loop/cron", "Feedback loop");
    }
  },
};