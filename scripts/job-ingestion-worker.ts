import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { startJobIngestionWorker } = await import("../src/services/queue/jobIngestionProcessor");
  const { startRuntimeFeedbackLoopScheduler } = await import("../src/services/feedbackLoop/runtime");
  const runtime = startJobIngestionWorker();
  // 10-minute feedback-loop background check (test mode by default, no emails).
  const feedbackLoop = startRuntimeFeedbackLoopScheduler();
  if (feedbackLoop) console.info(JSON.stringify({ event: "feedback_loop_scheduler_started" }));
  runtime.worker.on("error", () => console.error("Job ingestion worker connection error."));
  const stop = async () => {
    await feedbackLoop?.stop();
    await runtime.close();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
main().catch(() => { console.error("Job ingestion worker could not start."); process.exitCode = 1; });
