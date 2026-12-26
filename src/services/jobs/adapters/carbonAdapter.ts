import { z } from "zod";
import { BoardRequestError, DEFAULT_UPSTREAM_HEADERS, plainJobText, readBoundedJson } from "./publicBoard";
import { toDate } from "./portfolioBoardsCommon";
import type { RawIngestedJob } from "./types";

/**
 * Carbon (getcarbon.co) careers ingestion.
 *
 * Reverse-engineered 2026-12-25 via browser network capture: the public
 * Next.js careers app (`careers.getcarbon.co`, formerly `people.getcarbon.co`)
 * loads listings from the anonymous JSON endpoint
 *   GET https://careers.getcarbon.co/api/recruitment/jobs
 *   -> { jobs: [{ id, title, slug, location, employment_type, description,
 *        responsibilities, requirements, nice_to_haves, published_at,
 *        salary_range_min/max, department, ... }] }
 * The API answers plain server-side fetches (no browser/challenge needed);
 * detail pages live at /careers/{slug}. Discovered because the marketing
 * site links `carbon.bamboohr.com/jobs/` (dead) and `people.getcarbon.co`.
 */

export const CARBON_CAREERS_HOSTS = ["careers.getcarbon.co", "people.getcarbon.co", "ng.getcarbon.co", "www.getcarbon.co"] as const;
const CARBON_API_URL = "https://careers.getcarbon.co/api/recruitment/jobs";

const carbonJobSchema = z
  .object({
    id: z.string().min(1).max(100),
    title: z.string().min(1).max(300),
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/i).max(200),
    location: z.string().max(500).nullish(),
    employment_type: z.string().max(100).nullish(),
    description: z.string().max(100000).nullish(),
    responsibilities: z.string().max(100000).nullish(),
    requirements: z.string().max(100000).nullish(),
    nice_to_haves: z.string().max(100000).nullish(),
    published_at: z.union([z.number(), z.string()]).nullish(),
    salary_range_min: z.number().nonnegative().nullish(),
    salary_range_max: z.number().nonnegative().nullish(),
  })
  .passthrough();

const carbonResponseSchema = z
  .object({ jobs: z.array(z.unknown()).max(500) })
  .passthrough();

/** Maps one Carbon API posting to a `RawIngestedJob`, or `null` if unusable. */
export function normalizeCarbonJob(entry: unknown): RawIngestedJob | null {
  const parsed = carbonJobSchema.safeParse(entry);
  if (!parsed.success) return null;
  const job = parsed.data;

  const title = plainJobText(job.title).trim();
  if (!title) return null;
  const location = job.location ? plainJobText(job.location).trim() || undefined : undefined;
  const description = [
    job.description,
    job.responsibilities ? `Responsibilities:\n${job.responsibilities}` : null,
    job.requirements ? `Requirements:\n${job.requirements}` : null,
    job.nice_to_haves ? `Nice to have:\n${job.nice_to_haves}` : null,
  ]
    .filter(Boolean)
    .map((part) => plainJobText(part!))
    .join("\n\n")
    .slice(0, 50000);
  if (!description) return null;

  return {
    title,
    company: "Carbon",
    description,
    location,
    salaryMin: job.salary_range_min && job.salary_range_min > 0 ? job.salary_range_min : undefined,
    salaryMax: job.salary_range_max && job.salary_range_max > 0 ? job.salary_range_max : undefined,
    remoteType: /remote/i.test(location ?? "") ? "REMOTE_ONLY" : "ANY",
    atsPlatform: "OTHER",
    applicationUrl: `https://careers.getcarbon.co/careers/${job.slug}`,
    externalJobId: job.id,
    postedAt: toDate(job.published_at),
    sourceUrl: CARBON_API_URL,
  };
}

/** Fetches and normalizes all current Carbon openings from the public API. */
export async function fetchCarbonJobs(fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  const response = await fetcher(CARBON_API_URL, {
    headers: { ...DEFAULT_UPSTREAM_HEADERS, accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const payload = await readBoundedJson(response);
  const parsed = carbonResponseSchema.safeParse(payload);
  if (!parsed.success) throw new BoardRequestError(false, { stage: "shape" });

  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();
  for (const entry of parsed.data.jobs) {
    const job = normalizeCarbonJob(entry);
    if (!job || !job.externalJobId || seen.has(job.externalJobId)) continue;
    seen.add(job.externalJobId);
    jobs.push(job);
  }
  return jobs;
}
