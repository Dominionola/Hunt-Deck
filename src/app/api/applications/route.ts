import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { verifySameOrigin } from "@/lib/security/originCheck";
import {
  getUserPipelineApplications,
  createOrUpsertPipelineOpportunity,
} from "@/services/db/applicationService";
import { recordServerFeedbackEvent } from "@/services/feedbackLoop/service";
import { z } from "zod";

const createOpportunitySchema = z.object({
  jobId: z.string().min(1).max(120).optional(),
  company: z.string().min(1, "Company name is required"),
  role: z.string().min(1, "Role title is required"),
  location: z.string().optional(),
  workArrangement: z.enum(["remote", "hybrid", "onsite"]).optional(),
  salary: z.string().optional(),
  fitScore: z.number().min(0).max(100).optional(),
  stage: z.enum(["saved", "tailored", "applied", "interviewing", "offer"]).optional(),
  coverLetterText: z.string().max(50000).optional(),
  tailoredRoles: z
    .array(
      z.object({
        company: z.string().min(1).max(200),
        title: z.string().min(1).max(200),
        bullets: z.array(z.string().max(1000)).max(20),
      })
    )
    .max(20)
    .optional(),
  notes: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  contact: z
    .object({
      name: z.string(),
      role: z.string(),
      email: z.string().optional(),
      linkedInUrl: z.string().optional(),
    })
    .optional(),
  portalUrl: z.string().optional(),
  source: z.enum(["greenhouse", "lever", "ashby", "social", "direct"]).optional(),
});

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const applications = await getUserPipelineApplications(user.id);
    return NextResponse.json(
      {
        success: true,
        applications,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Failed to load applications." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const json = await request.json();
    const parsed = createOpportunitySchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid opportunity data.", details: parsed.error.format() },
        { status: 400 }
      );
    }

    const application = await createOrUpsertPipelineOpportunity(user.id, parsed.data);

    // Feedback loop: saving a job starts the save -> tailor -> apply attempt.
    await recordServerFeedbackEvent(user, {
      step: "apply_job",
      attemptId: `application:${application.id}`,
      kind: "START",
      subjectId: application.id,
      metadata: { entry: "applications_api" },
    });
    if (parsed.data.stage === "applied") {
      await recordServerFeedbackEvent(user, {
        step: "apply_job",
        attemptId: `application:${application.id}`,
        kind: "FINISH",
        success: true,
        subjectId: application.id,
        metadata: { entry: "applications_api" },
      });
    }

    return NextResponse.json(
      {
        success: true,
        application,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Failed to create application." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

