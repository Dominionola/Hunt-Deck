import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { feedbackLoopCasePatchSchema } from "@/lib/validations/feedbackLoop";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { patchFeedbackLoopCase } from "@/services/feedbackLoop/service";
import { FeedbackLoopTransitionError } from "@/services/feedbackLoop/stateMachine";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };

async function requireAdmin() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return { user: null, response: NextResponse.json({ error: "Authentication required." }, { status: 401, headers }) };
  }
  if (user.role !== "ADMIN") {
    return { user: null, response: NextResponse.json({ error: "Admin access required." }, { status: 403, headers }) };
  }
  return { user, response: null };
}

export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string }> },
) {
  const { response } = await requireAdmin();
  if (response) return response;

  const { id } = await props.params;
  try {
    const store = createPrismaFeedbackLoopStore(db);
    const record = await store.getCaseById(id);
    if (!record) {
      return NextResponse.json({ error: "Case not found." }, { status: 404, headers });
    }
    const transitions = await store.listTransitions(id);
    return NextResponse.json({ success: true, case: record, transitions }, { headers });
  } catch {
    return NextResponse.json({ error: "Failed to load case." }, { status: 500, headers });
  }
}

/**
 * PATCH /api/feedback-loop/cases/[id]
 * Admin-only operator workflow for one case:
 *   { action: "advance", correctionText? | fixProposalRef? | releaseVersion?, reason?, note? }
 *   { action: "close", reason }
 * Advancing only moves to the immediate next stage; closing skips remaining
 * stages and requires a reason.
 */
export async function PATCH(
  request: Request,
  props: { params: Promise<{ id: string }> },
) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const { response } = await requireAdmin();
  if (response) return response;

  const { id } = await props.params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }
  const parsed = feedbackLoopCasePatchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid case update." },
      { status: 400, headers },
    );
  }

  try {
    const store = createPrismaFeedbackLoopStore(db);
    const updated = await patchFeedbackLoopCase(store, id, parsed.data, { actor: "admin" });
    return NextResponse.json({ success: true, case: updated }, { headers });
  } catch (error) {
    if (error instanceof FeedbackLoopTransitionError) {
      const status = error.message === "Case not found." ? 404 : 400;
      return NextResponse.json({ error: error.message, code: error.code }, { status, headers });
    }
    return NextResponse.json({ error: "Failed to update case." }, { status: 500, headers });
  }
}
