import { NextResponse, after } from "next/server";
import { runWithDbSession } from "@/lib/db";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { recordServerFeedbackEvent, resolveFeedbackAttemptId } from "@/services/feedbackLoop/service";
import { completeOnboardingSchema } from "@/lib/validations/onboarding";
import {
  persistOnboarding,
  ensureOnboardingResumeEmbedding,
  OnboardingResumeUnavailable,
} from "@/services/onboarding/onboardingService";
import { runLowMatchBackfillForUser } from "@/services/jobs/lowMatchBackfill";

export async function POST(request: Request) {
  // Prevent cross-origin submissions
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  return runWithDbSession(async () => {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const attemptId = resolveFeedbackAttemptId(request, `onboarding:${user.id}`);
    await recordServerFeedbackEvent(user, {
      step: "onboarding",
      attemptId,
      kind: "START",
      metadata: { entry: "onboarding_api" },
    });
    const finishOnboarding = async (success: boolean, resumeId?: string) => {
      await recordServerFeedbackEvent(user, {
        step: "onboarding",
        attemptId,
        kind: "FINISH",
        success,
        expectedCount: 1,
        actualCount: success ? 1 : 0,
        subjectId: resumeId,
        metadata: { entry: "onboarding_api" },
      });
    };

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      await finishOnboarding(false);
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const parsed = completeOnboardingSchema.safeParse(body);
    if (!parsed.success) {
      await finishOnboarding(false);
      return NextResponse.json(
        { error: "Invalid onboarding payload", details: parsed.error.format() },
        { status: 400 }
      );
    }

    try {
      const result = await persistOnboarding(user, parsed.data);
      await ensureOnboardingResumeEmbedding(user.id, result.resumeId);
      await finishOnboarding(true, result.resumeId);

      // Post-response check: if the DB has too few compatible roles for this newly onboarded user,
      // ingest fresh roles matching their target titles and email them a welcome note with matches.
      const { targetsData, skillsData } = parsed.data;
      const preferredRemote =
        targetsData.workArrangement === "REMOTE" ? "REMOTE_ONLY" : targetsData.workArrangement;
      const verifiedSkills = skillsData.skills.filter((s) => s.isVerified).map((s) => s.name);
      after(async () => {
        try {
          await runWithDbSession(() =>
            runLowMatchBackfillForUser({
              userId: user.id,
              email: user.email,
              name: user.name,
              targetTitles: targetsData.targetTitles,
              skills: verifiedSkills,
              preferredRemote,
            })
          );
        } catch (backfillError) {
          console.error(
            JSON.stringify({
              event: "onboarding_low_match_backfill_failed",
              message: backfillError instanceof Error ? backfillError.message : "unknown",
            })
          );
        }
      });

      return NextResponse.json(
        { success: true, ...result },
        { headers: { "Cache-Control": "no-store" } }
      );
    } catch (error) {
      await finishOnboarding(false);
      if (error instanceof OnboardingResumeUnavailable) {
        return NextResponse.json({ error: "Resume not found. Please complete your upload again." },
          { status: 404, headers: { "Cache-Control": "no-store" } });
      }
      const candidate = error && typeof error === "object" && "code" in error ? error.code : undefined;
      const code = typeof candidate === "string" && ["P1001", "P1002", "P1017", "P2022", "P2024", "P2028", "P2034"].includes(candidate) ? candidate : "ONBOARDING_FAILED";
      console.error(JSON.stringify({ event: "onboarding_save_failed", code }));
      return NextResponse.json(
        { error: "Failed to persist onboarding profile." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }
  });
}

