import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { profilePreferencesSchema } from "@/lib/validations/profile";
import { verifySameOrigin } from "@/lib/security/originCheck";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }

  try {
    const profile = await db.profile.findUnique({
      where: { userId: user.id },
      select: {
        remotePreference: true,
        preferredLocations: true,
        targetTitles: true,
        minSalary: true,
        emailDigestEnabled: true,
        emailDigestDay: true,
        emailDigestHour: true,
        emailDigestTimezone: true,
      },
    });

    return NextResponse.json(
      {
        preferences: profile ?? {
          remotePreference: "ANY",
          preferredLocations: [],
          targetTitles: [],
          minSalary: null,
          emailDigestEnabled: true,
          emailDigestDay: 1,
          emailDigestHour: 9,
          emailDigestTimezone: "UTC",
        },
      },
      { headers }
    );
  } catch {
    return NextResponse.json({ error: "Could not load preferences." }, { status: 503, headers });
  }
}

export async function PATCH(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = profilePreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid preferences payload.", details: parsed.error.flatten() },
      { status: 400, headers }
    );
  }

  try {
    const updated = await db.profile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        remotePreference: parsed.data.remotePreference,
        preferredLocations: parsed.data.preferredLocations,
        targetTitles: parsed.data.targetTitles,
        minSalary: parsed.data.minSalary,
        emailDigestEnabled: parsed.data.emailDigestEnabled,
        emailDigestDay: parsed.data.emailDigestDay,
        emailDigestHour: parsed.data.emailDigestHour,
        emailDigestTimezone: parsed.data.emailDigestTimezone,
      },
      update: {
        remotePreference: parsed.data.remotePreference,
        preferredLocations: parsed.data.preferredLocations,
        targetTitles: parsed.data.targetTitles,
        minSalary: parsed.data.minSalary,
        emailDigestEnabled: parsed.data.emailDigestEnabled,
        emailDigestDay: parsed.data.emailDigestDay,
        emailDigestHour: parsed.data.emailDigestHour,
        emailDigestTimezone: parsed.data.emailDigestTimezone,
      },
      select: {
        remotePreference: true,
        preferredLocations: true,
        targetTitles: true,
        minSalary: true,
        emailDigestEnabled: true,
        emailDigestDay: true,
        emailDigestHour: true,
        emailDigestTimezone: true,
      },
    });

    return NextResponse.json({ success: true, preferences: updated }, { headers });
  } catch {
    return NextResponse.json({ error: "Could not save preferences." }, { status: 503, headers });
  }
}
