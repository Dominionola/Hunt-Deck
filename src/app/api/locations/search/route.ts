import { NextResponse } from "next/server";
import { z } from "zod";
import { searchGlobalLocations } from "@/services/jobs/globalLocations";

const locationSearchQuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
  limit: z.coerce.number().int().min(1).max(25).default(12),
});

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const parsed = locationSearchQuerySchema.safeParse(Object.fromEntries(params));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid location search query." }, { status: 400 });
  }

  const results = await searchGlobalLocations(parsed.data.q, parsed.data.limit);
  return NextResponse.json(
    { success: true, results },
    { headers: { "Cache-Control": "public, max-age=3600" } }
  );
}
