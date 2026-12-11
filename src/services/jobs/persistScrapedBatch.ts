import { db, runWithDbSession } from "@/lib/db";
import type { RawIngestedJob } from "./adapters/types";
import { persistIngestedJob } from "./persistJob";

/**
 * Best-effort persistence for live-scraped external feeds (Remotive, Himalayas,
 * Jobicy, Arbeitnow, JSearch). Skips postings already stored by applicationUrl
 * to avoid duplicate work and bounds each pass so search endpoints stay fast.
 */
export async function persistScrapedJobsBestEffort(
  jobs: RawIngestedJob[],
  maxToPersist = 5
): Promise<{ attempted: number; saved: number }> {
  if (jobs.length === 0 || maxToPersist <= 0) {
    return { attempted: 0, saved: 0 };
  }

  const candidateUrls = [...new Set(jobs.map((j) => j.applicationUrl).filter(Boolean))].slice(0, 25);
  if (candidateUrls.length === 0) {
    return { attempted: 0, saved: 0 };
  }

  let saved = 0;
  let attempted = 0;

  try {
    await runWithDbSession(async () => {
      const existing = await db.jobPosting.findMany({
        where: { applicationUrl: { in: candidateUrls } },
        select: { applicationUrl: true },
      });
      const existingUrls = new Set(existing.map((row) => row.applicationUrl));

      const freshJobs = jobs
        .filter((job) => !existingUrls.has(job.applicationUrl))
        .slice(0, maxToPersist);

      for (const job of freshJobs) {
        attempted += 1;
        try {
          await persistIngestedJob(job);
          saved += 1;
        } catch {
          // Best-effort: keep remaining jobs flowing even if one posting fails
        }
      }
    });
  } catch {
    // Non-blocking: live feed search still returns results even if DB is temporarily unavailable
  }

  return { attempted, saved };
}
