import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { getFeedbackLoopStatus } from "@/services/feedbackLoop/status";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };

/**
 * GET /api/feedback-loop/status
 * Admin-only: mode, stage counts, one case, sent-email count, next check time,
 * and recent alerts. Never returns a list of users or raw event payloads.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required." }, { status: 403, headers });
  }

  try {
    const status = await getFeedbackLoopStatus({ store: createPrismaFeedbackLoopStore(db) });
    return NextResponse.json(status, { headers });
  } catch {
    return NextResponse.json({ error: "Failed to load feedback loop status." }, { status: 500, headers });
  }
}
