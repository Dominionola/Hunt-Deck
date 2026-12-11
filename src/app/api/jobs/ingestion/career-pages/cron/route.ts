import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { scrapeCareerPage } from "@/services/jobs/adapters/careerPageAdapter";
import {
  discoverAndScrapeCareerPages,
  ROTATING_DISCOVERY_LOCATIONS,
} from "@/services/jobs/careerDiscoveryService";
import { persistIngestedJob } from "@/services/jobs/persistJob";

const headers = { "Cache-Control": "no-store" };

const cronBodySchema = z
  .object({
    location: z.string().trim().min(2).max(80).optional(),
    maxSites: z.number().int().min(1).max(6).optional(),
    includeDiscovery: z.boolean().default(true),
  })
  .strict();

function hasValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || token.length !== secret.length) return false;
  try {
    return timingSafeEqual(Buffer.from(token), Buffer.from(secret));
  } catch {
    return false;
  }
}

/**
 * Executes due scheduled custom career-page scrapers (`platform = 'OTHER'`) AND
 * runs automatic brand-new company career page discovery for rotating locations.
 * Authorized via valid `CRON_SECRET` Bearer token or signed-in `ADMIN` session.
 */
export async function POST(request: Request) {
  const authorizedBySecret = hasValidCronSecret(request);
  if (!authorizedBySecret) {
    const user = await getAuthenticatedUser();
    if (!user || user.role !== "ADMIN") {
      return NextResponse.json({ error: "Authorization required." }, { status: 403, headers });
    }
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
    }
  }

  let options: z.infer<typeof cronBodySchema> = { includeDiscovery: true };
  try {
    const raw = await request.text();
    if (raw.trim().length > 0 && raw.length <= 2048) {
      const parsed = cronBodySchema.safeParse(JSON.parse(raw));
      if (parsed.success) options = parsed.data;
    }
  } catch {
    // Ignore optional body parse failures on parameterless cron calls
  }

  const now = new Date();
  const forceAll = new URL(request.url).searchParams.get("force") === "1" && !authorizedBySecret;

  try {
    const dueRows = await db.$queryRaw<
      Array<{
        id: string;
        board: string;
        nextRunAt: Date;
        intervalHours: number;
      }>
    >`
      SELECT s.id, s.board, s."nextRunAt", s."intervalHours"
      FROM job_source_schedules s
      JOIN users u ON u.id = s."approvedBy" AND u.role::text = 'ADMIN'
      WHERE s.enabled = true
        AND s.platform::text = 'OTHER'
        AND (${forceAll} OR s."nextRunAt" <= ${now})
      ORDER BY s."nextRunAt", s.id
      LIMIT 6
    `;

    let processed = 0;
    let savedTotal = 0;
    let failedSources = 0;

    for (const row of dueRows) {
      try {
        const scrape = await scrapeCareerPage({
          url: row.board,
          maxJobs: 30,
          followDetailPages: true,
        });
        for (const posting of scrape.jobs) {
          try {
            await persistIngestedJob(posting);
            savedTotal++;
          } catch {
            // Keep remaining postings flowing
          }
        }
        const next = new Date(Date.now() + row.intervalHours * 60 * 60 * 1000);
        await db.$executeRaw`
          UPDATE job_source_schedules
          SET "nextRunAt" = ${next}
          WHERE id = ${row.id} AND enabled = true
        `;
        processed++;
      } catch {
        failedSources++;
      }
    }

    let discovery: Awaited<ReturnType<typeof discoverAndScrapeCareerPages>> | null = null;
    if (options.includeDiscovery) {
      const slot = Math.floor(Date.now() / (6 * 60 * 60 * 1000)) % ROTATING_DISCOVERY_LOCATIONS.length;
      const targetLocation = options.location ?? ROTATING_DISCOVERY_LOCATIONS[slot];
      discovery = await discoverAndScrapeCareerPages({
        location: targetLocation,
        maxSites: options.maxSites ?? 4,
        autoSchedule: true,
      });
    }

    return NextResponse.json(
      {
        due: dueRows.length,
        processed,
        saved: savedTotal + (discovery?.saved ?? 0),
        failedSources,
        discovery,
      },
      { headers }
    );
  } catch {
    return NextResponse.json(
      { error: "Automated career page run unavailable." },
      { status: 503, headers }
    );
  }
}
