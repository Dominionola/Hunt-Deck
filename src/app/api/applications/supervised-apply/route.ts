import { NextResponse } from "next/server";
import { db, runWithDbSession } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { getPrimaryResume, getUserResumes } from "@/services/db/resumeService";
import { supervisedApplyRequestSchema } from "@/lib/validations/supervisedApply";
import { resumeParsedDataSchema } from "@/lib/validations/resume";
import { orchestrateSupervisedApply } from "@/services/automation/supervisedApplyOrchestrator";

const headers = { "Cache-Control": "no-store" };

/**
 * Runs DB-backed reputation pacing + ATS form/quality-gate audit + TinyFish
 * browser pre-fill (when TINYFISH_API_KEY is configured) and persists the Apply Report.
 */
export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  return runWithDbSession(async () => {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
    }

    const parsed = supervisedApplyRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid supervised apply request." },
        { status: 400, headers }
      );
    }

    let resume = await getPrimaryResume(user.id);
    if (!resume) {
      resume = (await getUserResumes(user.id))[0] ?? null;
    }

    const parsedResumeResult = resume?.parsedData
      ? resumeParsedDataSchema.safeParse(resume.parsedData)
      : null;

    let existingApp: {
      id: string;
      interviewNotes: string | null;
      coverLetterText: string | null;
    } | null = null;

    if (parsed.data.applicationId) {
      existingApp = await db.application.findFirst({
        where: { id: parsed.data.applicationId, userId: user.id },
        select: { id: true, interviewNotes: true, coverLetterText: true },
      });
    }

    const outcome = await orchestrateSupervisedApply({
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      applicationId: parsed.data.applicationId,
      applicationUrl: parsed.data.applicationUrl,
      company: parsed.data.company,
      role: parsed.data.role,
      parsedResume: parsedResumeResult?.success ? parsedResumeResult.data : {},
      resumeFileUrl: resume?.originalFileUrl ?? null,
      resumeScore: resume?.atsScore ?? null,
      coverLetterText: existingApp?.coverLetterText ?? null,
    });

    if (!outcome.allowed) {
      return NextResponse.json(
        { success: false, error: outcome.error },
        { status: outcome.status, headers }
      );
    }

    if (existingApp) {
      let meta: Record<string, unknown> = {};
      if (existingApp.interviewNotes) {
        try {
          meta = JSON.parse(existingApp.interviewNotes) as Record<string, unknown>;
        } catch {
          meta = { notes: [existingApp.interviewNotes] };
        }
      }
      meta.applyReport = outcome.report;
      await db.application.update({
        where: { id: existingApp.id },
        data: { interviewNotes: JSON.stringify(meta) },
      });
    }

    return NextResponse.json(
      {
        success: true,
        configured: outcome.configured,
        report: outcome.report,
      },
      { headers }
    );
  });
}
