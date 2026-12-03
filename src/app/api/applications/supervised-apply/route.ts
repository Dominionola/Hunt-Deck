import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { getPrimaryResume } from "@/services/db/resumeService";
import { supervisedApplyRequestSchema } from "@/lib/validations/supervisedApply";
import { runSupervisedApply } from "@/services/apply/tinyfishApplyService";

const headers = { "Cache-Control": "no-store" };

/** Pre-fills an external job application via TinyFish and persists the Apply Report to CRM. */
export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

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

  const resume = await getPrimaryResume(user.id);
  const parsedResume = (resume?.parsedData ?? {}) as {
    fullName?: string;
    email?: string;
    phone?: string;
    location?: string;
  };

  const result = await runSupervisedApply({
    applicationUrl: parsed.data.applicationUrl,
    company: parsed.data.company,
    role: parsed.data.role,
    candidate: {
      fullName: parsedResume.fullName || user.email?.split("@")[0] || "Candidate",
      email: parsedResume.email || user.email || undefined,
      phone: parsedResume.phone || undefined,
      location: parsedResume.location || undefined,
    },
  });

  if (!result.configured) {
    return NextResponse.json(
      { success: false, configured: false, error: result.error },
      { status: 503, headers }
    );
  }

  if (parsed.data.applicationId) {
    const existing = await db.application.findFirst({
      where: { id: parsed.data.applicationId, userId: user.id },
      select: { id: true, interviewNotes: true },
    });
    if (existing) {
      let meta: Record<string, unknown> = {};
      if (existing.interviewNotes) {
        try {
          meta = JSON.parse(existing.interviewNotes) as Record<string, unknown>;
        } catch {
          meta = { notes: [existing.interviewNotes] };
        }
      }
      meta.applyReport = result.report;
      await db.application.update({
        where: { id: existing.id },
        data: { interviewNotes: JSON.stringify(meta) },
      });
    }
  }

  return NextResponse.json(
    { success: true, configured: true, report: result.report },
    { headers }
  );
}
