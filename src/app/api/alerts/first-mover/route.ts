import { NextResponse } from "next/server";
import { z } from "zod";
import { runWithDbSession } from "@/lib/db";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { evaluateUserFirstMoverAlerts } from "@/services/alerts/firstMoverService";

const headers = { "Cache-Control": "no-store" };

const triggerAlertsSchema = z
  .object({
    sendEmail: z.boolean().default(false),
    limit: z.number().int().min(1).max(20).default(8),
  })
  .strict();

export async function GET() {
  return runWithDbSession(async () => {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
    }

    try {
      const result = await evaluateUserFirstMoverAlerts(user.id, {
        dispatch: false,
        limit: 6,
      });
      return NextResponse.json({ success: true, ...result }, { headers });
    } catch {
      return NextResponse.json(
        { error: "Unable to evaluate first-mover alerts." },
        { status: 503, headers }
      );
    }
  });
}

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  return runWithDbSession(async () => {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
    }

    let rawBody: unknown = {};
    try {
      const text = await request.text();
      if (text.trim()) rawBody = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
    }

    const parsed = triggerAlertsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid alert dispatch options." },
        { status: 400, headers }
      );
    }

    try {
      const result = await evaluateUserFirstMoverAlerts(user.id, {
        dispatch: true,
        sendEmail: parsed.data.sendEmail,
        limit: parsed.data.limit,
      });
      return NextResponse.json({ success: true, ...result }, { headers });
    } catch {
      return NextResponse.json(
        { error: "Unable to dispatch first-mover alerts." },
        { status: 503, headers }
      );
    }
  });
}
