import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveVisitorLocation } from "@/services/jobs/visitorLocation";

const querySchema = z.object({
  tz: z.string().trim().max(80).optional(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    tz: searchParams.get("tz") ?? undefined,
  });

  const location = await resolveVisitorLocation(
    request,
    parsed.success ? parsed.data.tz : undefined
  );

  return NextResponse.json(
    { success: true, location },
    { headers: { "Cache-Control": "no-store" } }
  );
}
