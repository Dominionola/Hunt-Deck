import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };

const proofSchema = z
  .object({
    step: z.string().trim().min(1).max(64),
    releaseVersion: z.string().trim().min(1).max(64),
    fixProposalRef: z.string().trim().min(1).max(300),
    verified: z.literal(true),
    method: z.literal("live_action"),
    evidence: z.string().trim().min(3).max(4000),
    testAccount: z.string().trim().min(1).max(120),
    checkedAt: z.string().datetime({ offset: true }),
  })
  .strict();

/**
 * POST /api/feedback-loop/release-proofs
 * Admin-only: record the result of actually running the affected action on
 * the live version with a test account. A merged PR alone is not a proof.
 */
export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Admin access required." }, { status: 403, headers });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }
  const parsed = proofSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid release proof." }, { status: 400, headers });
  }

  try {
    const store = createPrismaFeedbackLoopStore(db);
    const proof = await store.upsertReleaseProof({
      step: parsed.data.step,
      releaseVersion: parsed.data.releaseVersion,
      fixProposalRef: parsed.data.fixProposalRef,
      verified: true,
      method: "live_action",
      evidence: parsed.data.evidence,
      testAccount: parsed.data.testAccount,
      checkedAt: new Date(parsed.data.checkedAt),
    });
    return NextResponse.json({ success: true, proof }, { headers });
  } catch {
    return NextResponse.json({ error: "Failed to record release proof." }, { status: 500, headers });
  }
}
