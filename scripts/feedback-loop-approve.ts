import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

/**
 * Record explicit owner approval for first emails and fix notices.
 * Usage: npm run feedback-loop:approve -- --approved-by "Dominion" --confirm
 */
async function main() {
  const args = process.argv.slice(2);
  const byIndex = args.findIndex((arg) => arg === "--approved-by");
  const approvedBy = byIndex >= 0 ? args[byIndex + 1] : "";
  const confirmed = args.includes("--confirm");
  if (!approvedBy || !confirmed) {
    console.log(
      JSON.stringify({
        ok: false,
        error: "Approval not recorded. Pass --approved-by <name> --confirm after explicit owner approval.",
      }),
    );
    process.exitCode = 1;
    return;
  }
  const { db } = await import("../src/lib/db");
  const { createPrismaFeedbackLoopStore } = await import("../src/services/feedbackLoop/store");
  const { approveFeedbackLoop } = await import("../src/services/feedbackLoop/service");
  await approveFeedbackLoop(createPrismaFeedbackLoopStore(db), approvedBy);
  await db.$disconnect().catch(() => {});
  console.log(JSON.stringify({ ok: true, approvedBy, scope: ["first_emails", "fix_notices"] }));
}

main().catch(() => {
  console.error(JSON.stringify({ ok: false, error: "Approval could not be recorded." }));
  process.exitCode = 1;
});
