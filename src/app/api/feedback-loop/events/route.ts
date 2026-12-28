import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { feedbackLoopEventSchema } from "@/lib/validations/feedbackLoop";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { getAppVersion } from "@/services/feedbackLoop/config";
import { ingestFeedbackLoopEvents } from "@/services/feedbackLoop/service";
import { createPrismaFeedbackLoopStore } from "@/services/feedbackLoop/store";

const headers = { "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 8192;

/**
 * POST /api/feedback-loop/events
 * Records one canonical app event for the signed-in user. The signed-in ID is
 * always the verified session's Supabase authSubject, never a body field.
 */
export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }
  if (!user.authSubject) {
    return NextResponse.json(
      { error: "Account has no verified sign-in ID." },
      { status: 409, headers },
    );
  }

  const raw = await request.text().catch(() => "");
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Event payload too large." }, { status: 413, headers });
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = feedbackLoopEventSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid feedback loop event.",
        details: parsed.error.format(),
      },
      { status: 400, headers },
    );
  }

  try {
    const store = createPrismaFeedbackLoopStore(db);
    const result = await ingestFeedbackLoopEvents(store, [
      {
        eventId: parsed.data.eventId,
        signedInId: user.authSubject,
        step: parsed.data.step,
        attemptId: parsed.data.attemptId,
        kind: parsed.data.kind,
        occurredAt: new Date(parsed.data.occurredAt),
        appVersion: parsed.data.appVersion ?? getAppVersion(),
        success: parsed.data.success ?? null,
        expectedCount: parsed.data.expectedCount ?? null,
        actualCount: parsed.data.actualCount ?? null,
        subjectId: parsed.data.subjectId ?? null,
        metadata: parsed.data.metadata ?? null,
        source: "app",
      },
    ]);
    return NextResponse.json(
      {
        success: true,
        inserted: result.inserted,
        duplicate: result.inserted === 0,
      },
      { status: result.inserted === 0 ? 200 : 201, headers },
    );
  } catch {
    return NextResponse.json({ error: "Failed to record event." }, { status: 500, headers });
  }
}
