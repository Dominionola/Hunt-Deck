import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };

/**
 * GET /api/feedback-loop/notices?status=draft|sent|failed
 * Admin-only: review fix-notice drafts ("otherwise draft it for me") and sent
 * notices with their thread links.
 */
export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Admin access required." }, { status: 403, headers });

  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  try {
    const store = createPrismaFeedbackLoopStore(db);
    const notices = await store.listNotices({
      status: status === "draft" || status === "sent" || status === "failed" ? status : undefined,
      limit: 100,
    });
    return NextResponse.json({ success: true, notices }, { headers });
  } catch {
    return NextResponse.json({ error: "Failed to load notices." }, { status: 500, headers });
  }
}
