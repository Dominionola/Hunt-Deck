import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { processWeeklyDigests } from "@/services/email/weeklyDigest";

const headers = { "Cache-Control": "no-store" };

/**
 * Validate the CRON_SECRET Bearer token
 */
function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return false;
  try {
    // Hash both values to a fixed length so comparison time does not reveal the secret length.
    const tokenDigest = createHash("sha256").update(token).digest();
    const secretDigest = createHash("sha256").update(secret).digest();
    return timingSafeEqual(tokenDigest, secretDigest);
  } catch {
    return false;
  }
}

/**
 * POST /api/notifications/weekly-digest/cron
 *
 * Triggers the weekly digest email process for all eligible users.
 * Authorized via valid CRON_SECRET Bearer token or ADMIN session.
 *
 * Expected to be called by a scheduler (e.g., Cloudflare Cron Triggers, Vercel Cron)
 * on the desired day/hour (e.g., every Monday at 9 AM UTC).
 *
 * The actual per-user scheduling (day, hour, timezone) is handled by
 * the user's Profile preferences in the database.
 */
export async function POST(request: Request) {
  const authorizedBySecret = hasValidCronSecret(request);

  if (!authorizedBySecret) {
    // Allow admin users to trigger manually for testing
    const originError = verifySameOrigin(request);
    if (originError) return originError;

    const { getAuthenticatedUser } = await import("@/services/auth/serverAuth");
    const user = await getAuthenticatedUser();
    if (!user || user.role !== "ADMIN") {
      return NextResponse.json({ error: "Authorization required." }, { status: 403, headers });
    }
  }

  try {
    const result = await processWeeklyDigests();

    return NextResponse.json(
      {
        success: true,
        timestamp: new Date().toISOString(),
        ...result,
      },
      { headers }
    );
  } catch (error) {
    console.error("Weekly digest cron failed:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Weekly digest processing failed.",
        timestamp: new Date().toISOString(),
      },
      { status: 500, headers }
    );
  }
}
