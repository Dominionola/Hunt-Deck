import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { approveFeedbackLoop } from "@/services/feedbackLoop/service";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };
const approvalSchema = z.object({ approvedBy: z.string().trim().min(2).max(80) }).strict();

/**
 * POST /api/feedback-loop/approval
 * Admin-only, called only after the owner explicitly approves first emails
 * and fix notices. Stores approvalAt/approvedBy on the singleton state; live
 * mode holds all sends until this exists.
 */
export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required." }, { status: 403, headers });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }
  const parsed = approvalSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid approval." }, { status: 400, headers });
  }

  try {
    const store = createPrismaFeedbackLoopStore(db);
    await approveFeedbackLoop(store, parsed.data.approvedBy);
    return NextResponse.json(
      { success: true, approvedBy: parsed.data.approvedBy, scope: ["first_emails", "fix_notices"] },
      { headers },
    );
  } catch {
    return NextResponse.json({ error: "Failed to record approval." }, { status: 500, headers });
  }
}
