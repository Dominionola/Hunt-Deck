import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import {
  careerPageIngestionRequestSchema,
  careerPageScheduleSchema,
} from "@/lib/validations/careerPage";
import {
  CURATED_CAREER_PAGES,
  listScheduledCareerPages,
  scrapeCareerPage,
} from "@/services/jobs/adapters/careerPageAdapter";
import {
  approveCareerPageSource,
  disableSource,
  sourceDisableSchema,
} from "@/services/jobs/approvedSources";
import { db } from "@/lib/db";
import { persistIngestedJob } from "@/services/jobs/persistJob";
import { enqueueCareerPageIngestion } from "@/services/queue/jobIngestionQueue";
import { ExternalJobFetchError } from "@/services/jobs/externalJobExtractor";

const headers = { "Cache-Control": "no-store" };

function checkSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/** Lists curated career pages and any scheduled custom career-page scrapers. */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403, headers });
  }

  let schedules: Awaited<ReturnType<typeof listScheduledCareerPages>> = [];
  let schedulingEnabled = process.env.JOB_SOURCE_SCHEDULER_ENABLED === "1";

  try {
    schedules = await listScheduledCareerPages();
  } catch {
    schedulingEnabled = false;
  }

  // Which sites have already been scraped, derived from the jobs actually in
  // the database (one-off sync scrapes keep no separate run history).
  let scrapedSites: Record<string, { roles: number; lastScrapedAt: string }> = {};
  try {
    const rows = await db.$queryRaw<Array<{ host: string; roles: number; last: Date }>>`
      SELECT lower(split_part(split_part("applicationUrl", '://', 2), '/', 1)) AS host,
             count(*)::int AS roles, max("updatedAt") AS last
      FROM job_postings
      WHERE "atsPlatform"::text = 'OTHER' AND "applicationUrl" LIKE 'http%'
      GROUP BY 1
    `;
    scrapedSites = Object.fromEntries(
      rows.map((r) => [r.host.replace(/^www\./, ""), { roles: r.roles, lastScrapedAt: new Date(r.last).toISOString() }])
    );
  } catch {
    scrapedSites = {};
  }

  return NextResponse.json(
    {
      curated: CURATED_CAREER_PAGES,
      schedules,
      schedulingEnabled,
      scrapedSites,
    },
    { headers }
  );
}

/** Scrapes a public HTTPS career page (sync or queued) and persists discovered jobs. */
export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403, headers });
  }
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 8192) {
      return NextResponse.json({ error: "Request too large." }, { status: 413, headers });
    }
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = careerPageIngestionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Enter a valid public HTTPS career page URL." },
      { status: 400, headers }
    );
  }

  if (parsed.data.mode === "queue") {
    try {
      const job = await enqueueCareerPageIngestion({
        userId: user.id,
        url: parsed.data.url,
        companyName: parsed.data.companyName,
        defaultLocation: parsed.data.defaultLocation,
        maxJobs: parsed.data.maxJobs,
        followDetailPages: parsed.data.followDetailPages,
      });
      return NextResponse.json({ mode: "queue", jobId: job.id }, { status: 202, headers });
    } catch {
      return NextResponse.json(
        { error: "Career page queue is temporarily unavailable. Retry in Instant Sync mode." },
        { status: 503, headers }
      );
    }
  }

  try {
    const scrape = await scrapeCareerPage({
      url: parsed.data.url,
      companyName: parsed.data.companyName,
      defaultLocation: parsed.data.defaultLocation,
      maxJobs: parsed.data.maxJobs,
      followDetailPages: parsed.data.followDetailPages,
    });

    let saved = 0;
    let created = 0;
    let embedded = 0;
    let failed = scrape.invalid;
    const statuses: Array<"new" | "existing" | "failed"> = [];

    for (const posting of scrape.jobs) {
      try {
        const res = await persistIngestedJob(posting);
        saved++;
        if (res.created) created++;
        if (res.embedded) embedded++;
        statuses.push(res.created ? "new" : "existing");
      } catch (error) {
        console.error("[career-pages] Failed to persist job:", error);
        failed++;
        statuses.push("failed");
      }
    }

    return NextResponse.json(
      {
        mode: "sync",
        sourceUrl: scrape.sourceUrl,
        companyName: scrape.companyName,
        strategy: scrape.strategy,
        fetched: scrape.fetched,
        selected: scrape.selected,
        saved,
        created,
        updated: saved - created,
        embedded,
        failed,
        preview: scrape.jobs.slice(0, 12).map((job, i) => ({
          title: job.title,
          company: job.company,
          location: job.location ?? null,
          remoteType: job.remoteType,
          applicationUrl: job.applicationUrl,
          status: statuses[i] ?? "existing",
        })),
      },
      { headers }
    );
  } catch (error) {
    if (error instanceof ExternalJobFetchError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers });
    }
    return NextResponse.json(
      { error: "Could not extract jobs from that career page right now." },
      { status: 422, headers }
    );
  }
}

/** Approves a custom career page URL for automatic scheduled scraping. */
export async function PUT(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403, headers });
  }
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
  }
  if (process.env.JOB_SOURCE_SCHEDULER_ENABLED !== "1") {
    return NextResponse.json({ error: "Source scheduling is not enabled." }, { status: 503, headers });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 4096) {
      return NextResponse.json({ error: "Request too large." }, { status: 413, headers });
    }
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = careerPageScheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Confirm terms review and enter a valid HTTPS URL." },
      { status: 400, headers }
    );
  }

  try {
    const created = await approveCareerPageSource(user.id, parsed.data);
    return NextResponse.json({ scheduled: true, id: created.id }, { headers });
  } catch (error) {
    const message =
      error instanceof Error && error.message === "Source schedule limit reached."
        ? "Maximum 50 active source schedules reached. Disable an older schedule first."
        : "Could not save career page schedule.";
    return NextResponse.json({ error: message }, { status: 422, headers });
  }
}

/** Disables an existing scheduled career-page scraper. */
export async function DELETE(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin authorization required." }, { status: 403, headers });
  }
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 2048) {
      return NextResponse.json({ error: "Request too large." }, { status: 413, headers });
    }
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = sourceDisableSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid schedule identifier." }, { status: 400, headers });
  }

  try {
    const updated = await disableSource(user.id, parsed.data);
    return updated
      ? NextResponse.json({ disabled: true }, { headers })
      : NextResponse.json({ error: "Schedule not found." }, { status: 404, headers });
  } catch {
    return NextResponse.json({ error: "Could not disable schedule." }, { status: 503, headers });
  }
}
