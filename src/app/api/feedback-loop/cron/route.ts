import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { runScheduledFeedbackLoopCheck } from "@/services/feedbackLoop/runtime";

const headers = { "Cache-Control": "no-store" };

function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return false;
  try {
    const tokenDigest = createHash("sha256").update(token).digest();
    const secretDigest = createHash("sha256").update(secret).digest();
    return timingSafeEqual(tokenDigest, secretDigest);
  } catch {
    return false;
  }
}

/**
 * POST /api/feedback-loop/cron
 * Manual/HTTP trigger for the same check the always-on worker runs every ten
 * minutes. Authorized with CRON_SECRET Bearer token or an ADMIN session.
 */
export async function POST(request: Request) {
  if (!hasValidCronSecret(request)) {
    const originError = verifySameOrigin(request);
    if (originError) return originError;
    const user = await getAuthenticatedUser();
    if (!user || user.role !== "ADMIN") {
      return NextResponse.json({ error: "Authorization required." }, { status: 403, headers });
    }
  }

  try {
    const summary = await runScheduledFeedbackLoopCheck();
    return NextResponse.json(summary, { status: summary.ok ? 200 : 500, headers });
  } catch {
    return NextResponse.json(
      { success: false, error: "Feedback loop check failed." },
      { status: 500, headers },
    );
  }
}
