import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { optOutFeedbackLoop } from "@/services/feedbackLoop/service";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };
const optOutSchema = z
  .object({
    email: z.string().trim().email().max(320),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

/** POST /api/feedback-loop/opt-outs — admin-only opt-out; every later check holds this email. */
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
  const parsed = optOutSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid opt-out." }, { status: 400, headers });
  }

  try {
    const store = createPrismaFeedbackLoopStore(db);
    await optOutFeedbackLoop(store, parsed.data.email, parsed.data.reason);
    return NextResponse.json({ success: true }, { headers });
  } catch {
    return NextResponse.json({ error: "Failed to record opt-out." }, { status: 500, headers });
  }
}
