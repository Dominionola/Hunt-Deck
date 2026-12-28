import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const statusOnly = process.argv.includes("--status");
  const { db } = await import("../src/lib/db");
  const { createPrismaFeedbackLoopStore } = await import("../src/services/feedbackLoop/store");
  const { getFeedbackLoopStatus } = await import("../src/services/feedbackLoop/status");
  const store = createPrismaFeedbackLoopStore(db);

  if (statusOnly) {
    const status = await getFeedbackLoopStatus({ store });
    console.log(JSON.stringify(status, null, 2));
    await db.$disconnect().catch(() => {});
    return;
  }

  const { runScheduledFeedbackLoopCheck } = await import("../src/services/feedbackLoop/runtime");
  const summary = await runScheduledFeedbackLoopCheck();
  console.log(JSON.stringify(summary, null, 2));
  await db.$disconnect().catch(() => {});
  if (!summary.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.name : "unknown" }));
  process.exitCode = 1;
});
