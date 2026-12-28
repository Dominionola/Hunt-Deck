import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { verifySameOrigin } from "@/lib/security/originCheck";
import {
  updatePipelineStage,
  addApplicationNote,
  deleteApplication,
} from "@/services/db/applicationService";
import { recordServerFeedbackEvent } from "@/services/feedbackLoop/service";
import { z } from "zod";

const patchApplicationSchema = z.object({
  stage: z.enum(["saved", "tailored", "applied", "interviewing", "offer"]).optional(),
  note: z.string().optional(),
});

export async function PATCH(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { id } = await props.params;

  try {
    const json = await request.json();
    const parsed = patchApplicationSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid patch payload.", details: parsed.error.format() },
        { status: 400 }
      );
    }

    let updated;
    if (parsed.data.stage) {
      updated = await updatePipelineStage(user.id, id, parsed.data.stage, parsed.data.note);
      if (parsed.data.stage === "applied") {
        await recordServerFeedbackEvent(user, {
          step: "apply_job",
          attemptId: `application:${id}`,
          kind: "FINISH",
          success: true,
          subjectId: id,
          metadata: { entry: "applications_api" },
        });
      }
    } else if (parsed.data.note) {
      updated = await addApplicationNote(user.id, id, parsed.data.note);
    } else {
      return NextResponse.json({ error: "No update parameters provided." }, { status: 400 });
    }

    return NextResponse.json(
      { success: true, application: updated },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Failed to update application." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

export async function DELETE(
  request: Request,
  props: { params: Promise<{ id: string }> }
) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { id } = await props.params;

  try {
    await deleteApplication(user.id, id);
    return NextResponse.json(
      { success: true, message: "Application removed from pipeline." },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Failed to delete application." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

