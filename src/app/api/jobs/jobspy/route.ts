import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import {
  jobspyBatchSchema,
  normalizeJobSpyBatch,
} from "@/services/jobs/adapters/jobspyNormalizer";
import { persistIngestedJob } from "@/services/jobs/persistJob";

const headers = { "Cache-Control": "no-store" };

/**
 * Ingests a batch of jobs scraped by scripts/jobspy_ingest.py into job_postings.
 * Authorized by ADMIN session or x-jobspy-token matching JOBSPY_INGEST_TOKEN.
 */
export async function POST(request: Request) {
  const configuredToken = process.env.JOBSPY_INGEST_TOKEN?.trim();
  const providedToken = request.headers.get("x-jobspy-token")?.trim();
  const tokenAuthorized = Boolean(
    configuredToken && providedToken && configuredToken === providedToken
  );

  if (!tokenAuthorized) {
    const user = await getAuthenticatedUser();
    if (!user || user.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Admin session or valid x-jobspy-token required." },
        { status: 403, headers }
      );
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = jobspyBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid JobSpy batch payload." },
      { status: 400, headers }
    );
  }

  const normalized = normalizeJobSpyBatch(parsed.data.jobs);
  let persisted = 0;
  let failed = 0;

  for (const job of normalized) {
    try {
      await persistIngestedJob(job);
      persisted += 1;
    } catch {
      failed += 1;
    }
  }

  return NextResponse.json(
    { success: true, received: normalized.length, persisted, failed },
    { headers }
  );
}
