import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { discoverAndScrapeCareerPages } from "@/services/jobs/careerDiscoveryService";

const headers = { "Cache-Control": "no-store" };

const discoverBodySchema = z
  .object({
    location: z.string().trim().min(2).max(80).default("Nigeria"),
    maxSites: z.number().int().min(1).max(6).default(4),
    autoSchedule: z.boolean().default(true),
  })
  .strict();

/** Admin-only automatic discovery + scraping of brand-new employer career pages by location. */
export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403, headers });
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
  }

  let body: unknown = {};
  try {
    const raw = await request.text();
    if (raw.length > 4096) {
      return NextResponse.json({ error: "Request too large." }, { status: 413, headers });
    }
    if (raw.trim()) body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = discoverBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid target city or region." }, { status: 400, headers });
  }

  try {
    const result = await discoverAndScrapeCareerPages({
      location: parsed.data.location,
      maxSites: parsed.data.maxSites,
      autoSchedule: parsed.data.autoSchedule,
    });
    return NextResponse.json(result, { headers });
  } catch {
    return NextResponse.json(
      { error: "Career discovery is temporarily unavailable." },
      { status: 503, headers }
    );
  }
}
