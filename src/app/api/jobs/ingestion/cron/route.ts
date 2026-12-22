import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ingestionSourceSchema } from "@/lib/validations/jobIngestion";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { enqueueScheduledIngestion } from "@/services/queue/jobIngestionQueue";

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

interface DueRow {
  id: string;
  platform: string;
  board: string;
  nextRunAt: Date;
  intervalHours: number;
}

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
    const dueRows: DueRow[] = await db.$queryRaw`
      SELECT s.id, s.platform::text AS platform, s.board, s."nextRunAt", s."intervalHours"
      FROM job_source_schedules s
      JOIN users u ON u.id = s."approvedBy" AND u.role::text = 'ADMIN'
      WHERE s.enabled = true
        AND (${forceAll} OR s."nextRunAt" <= ${now})
      ORDER BY s."nextRunAt", s.id
      LIMIT ${options.maxSources}
    `;

    let enqueued = 0;
    let failedSources = 0;

    for (const row of dueRows) {
      try {
        if (row.platform === "OTHER") {
          failedSources++;
          continue;
        }

        const source = ingestionSourceSchema.safeParse({ platform: row.platform, board: row.board });
        if (!source.success) {
          failedSources++;
          continue;
        }

        const dueAt = row.nextRunAt;
        await enqueueScheduledIngestion(
          {
            userId: "system",
            sources: [source.data],
            scheduleId: row.id,
          },
          dueAt
        );
        enqueued++;
      } catch {
        failedSources++;
      }
    }

    return NextResponse.json(
      { due: dueRows.length, enqueued, failedSources },
      { headers },
    );
  } catch {
    return NextResponse.json(
      { error: "Scheduled job ingestion unavailable." },
      { status: 503, headers },
    );
  }
}