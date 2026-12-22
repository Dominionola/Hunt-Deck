import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ingestionSourceSchema } from "@/lib/validations/jobIngestion";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { scrapeCareerPage } from "@/services/jobs/adapters/careerPageAdapter";
import { fetchPublicBoard } from "@/services/jobs/adapters/publicBoard";
import { persistIngestedJob } from "@/services/jobs/persistJob";

const headers = { "Cache-Control": "no-store" };

const cronBodySchema = z
  .object({
    maxSources: z.number().int().min(1).max(6).default(3),
    maxJobsPerSource: z.number().int().min(1).max(100).default(40),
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
 * Runs a bounded batch of due approved `job_source_schedules` (ATS/Workday/Getro/Consider
 * boards and `OTHER` career pages). Intended for the Mon/Wed/Fri Cloudflare cron trigger
 * (`0 6 * * 1,3,5`) so each Worker invocation stays well under subrequest/CPU limits.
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

  let options: z.infer<typeof cronBodySchema> = { maxSources: 3, maxJobsPerSource: 40 };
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
        platform: string;
        board: string;
        nextRunAt: Date;
        intervalHours: number;
      }>
    >`
      SELECT s.id, s.platform::text AS platform, s.board, s."nextRunAt", s."intervalHours"
      FROM job_source_schedules s
      JOIN users u ON u.id = s."approvedBy" AND u.role::text = 'ADMIN'
      WHERE s.enabled = true
        AND (${forceAll} OR s."nextRunAt" <= ${now})
      ORDER BY s."nextRunAt", s.id
      LIMIT ${options.maxSources}
    `;

    let processed = 0;
    let saved = 0;
    let failedJobs = 0;
    let failedSources = 0;

    for (const row of dueRows) {
      try {
        let jobs;
        if (row.platform === "OTHER") {
          const scrape = await scrapeCareerPage({
            url: row.board,
            maxJobs: Math.min(options.maxJobsPerSource, 30),
            followDetailPages: true,
          });
          jobs = scrape.jobs;
        } else {
          const source = ingestionSourceSchema.safeParse({ platform: row.platform, board: row.board });
          if (!source.success) {
            failedSources++;
            continue;
          }
          const batch = await fetchPublicBoard(source.data, undefined, 0);
          jobs = batch.jobs.slice(0, options.maxJobsPerSource);
        }

        for (const posting of jobs) {
          try {
            await persistIngestedJob(posting);
            saved++;
          } catch {
            failedJobs++;
          }
        }

        const next = new Date(Date.now() + row.intervalHours * 60 * 60 * 1000);
        await db.$executeRaw`
          UPDATE job_source_schedules
          SET "nextRunAt" = ${next}
          WHERE id = ${row.id} AND enabled = true AND "nextRunAt" = ${row.nextRunAt}
        `;
        processed++;
      } catch {
        failedSources++;
      }
    }

    return NextResponse.json(
      { due: dueRows.length, processed, saved, failedJobs, failedSources },
      { headers },
    );
  } catch {
    return NextResponse.json(
      { error: "Scheduled job ingestion unavailable." },
      { status: 503, headers },
    );
  }
}
