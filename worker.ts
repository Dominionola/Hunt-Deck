/// <reference types="@cloudflare/workers-types" />

import openNextWorker from "./.open-next/worker.js";

export default {
  ...openNextWorker,
  async scheduled(
    event: ScheduledEvent,
    env: CloudflareEnv,
    ctx: ExecutionContext
  ) {
    // Handle weekly digest cron (every Monday at 9 AM UTC)
    if (event.cron === "0 9 * * 1") {
      ctx.waitUntil(
        fetch(new URL("/api/notifications/weekly-digest/cron", env.SITE_URL).toString(), {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.CRON_SECRET}`,
            "Content-Type": "application/json",
          },
        }).then((res) => {
          if (!res.ok) {
            console.error(`Weekly digest cron failed: ${res.status} ${res.statusText}`);
          }
        }).catch((err) => {
          console.error("Weekly digest cron error:", err);
        })
      );
    }
  },
};