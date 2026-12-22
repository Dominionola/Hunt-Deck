import { z } from "zod";
import {
  BoardRequestError,
  DEFAULT_UPSTREAM_HEADERS,
  plainJobText,
  readBoundedJson,
  safeHttpsUrl,
} from "./publicBoard";
import { normalizePublicHostname, readBoundedText, toDate } from "./portfolioBoardsCommon";
import type { RawIngestedJob } from "./types";

/**
 * Getro job-board ingestion (VC "talent network" portfolio boards).
 *
 * Getro powers many VC/accelerator portfolio boards (e.g. Accel at
 * `jobs.accel.com`). Each board is a numeric "collection id", resolved from the
 * board page's `__NEXT_DATA__` (`props.pageProps.network.id`), then queried via
 * the anonymous public search API:
 *
 *   POST https://api.getro.com/api/v2/collections/{id}/search/jobs
 *   body: {"hitsPerPage":20,"page":N,"filters":{"page":N},"query":""}
 *   -> { results: { jobs: [ {id,title,url,work_mode,locations[],
 *        organization:{name},created_at,...} ], count } }
 *
 * Each posting belongs to a portfolio company (`organization.name`); `url` is
 * the company's first-party ATS apply link. The listing carries structured
 * facets but no description, so the description is synthesized (like Workday).
 * Results are newest-first (`created_at` descending), so the first pages are
 * the most recent postings.
 */

const HITS_PER_PAGE = 20;

const getroNextDataSchema = z
  .object({
    props: z.object({
      pageProps: z.object({
        network: z.object({ id: z.union([z.string(), z.number()]) }).passthrough(),
      }).passthrough(),
    }).passthrough(),
  })
  .passthrough();

/** Extracts the numeric `network.id` from a Getro board page's `__NEXT_DATA__`. */
export function extractGetroCollectionId(html: string): string | null {
  const match = html.match(/<script\b[^>]*\sid\s*=\s*["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return null;
  let data: unknown;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return null;
  }
  const parsed = getroNextDataSchema.safeParse(data);
  if (!parsed.success) return null;
  const id = String(parsed.data.props.pageProps.network.id).trim();
  return /^\d+$/.test(id) && /[1-9]/.test(id) ? id : null;
}

/** Resolves a Getro board's numeric collection id from its jobs page. */
export async function resolveGetroCollectionId(host: string, fetcher: typeof fetch = fetch): Promise<string> {
  const response = await fetcher(`https://${host}/jobs`, {
    headers: { accept: "text/html", "user-agent": DEFAULT_UPSTREAM_HEADERS["User-Agent"] },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const html = await readBoundedText(response);
  const id = extractGetroCollectionId(html);
  if (!id) throw new BoardRequestError(false, { stage: "shape" });
  return id;
}

const getroJobSchema = z
  .object({
    id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
    title: z.string().min(1).max(300),
    url: z.string().min(1).max(2000),
    work_mode: z.string().max(50).nullish(),
    locations: z.array(z.string().max(500)).max(100).optional(),
    searchable_locations: z.array(z.string().max(500)).max(100).optional(),
    created_at: z.union([z.number(), z.string()]).nullish(),
    organization: z.object({ name: z.string().min(1).max(300) }).passthrough().nullish(),
  })
  .passthrough();

const getroResponseSchema = z
  .object({
    results: z
      .object({
        jobs: z.array(z.unknown()).max(1000),
        count: z.number().int().nonnegative().optional(),
      })
      .passthrough(),
  })
  .passthrough();

/** Maps one Getro posting to a `RawIngestedJob`, or `null` if unusable. */
export function normalizeGetroJob(entry: unknown, host: string): RawIngestedJob | null {
  const parsed = getroJobSchema.safeParse(entry);
  if (!parsed.success) return null;
  const job = parsed.data;

  const title = plainJobText(job.title).trim();
  if (!title) return null;
  const company = job.organization?.name?.trim() || "";
  if (!company) return null;
  const url = safeHttpsUrl(job.url);
  if (!url) return null;

  const rawLocations = job.locations?.length ? job.locations : job.searchable_locations ?? [];
  const location =
    [...new Set(rawLocations.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim()))].join(", ") ||
    undefined;

  const remoteType: RawIngestedJob["remoteType"] =
    job.work_mode === "remote" || /remote/i.test(location ?? "") ? "REMOTE_ONLY" : "ANY";
  const description = [title, location ? `Location: ${location}` : null].filter(Boolean).join(" — ");

  return {
    title,
    company,
    description,
    location,
    remoteType,
    atsPlatform: "GETRO",
    applicationUrl: url,
    externalJobId: String(job.id),
    postedAt: toDate(job.created_at),
    sourceUrl: `https://${host}/jobs`,
  };
}

/** Fetches and validates one Getro search page (20 postings). */
async function fetchGetroPage(
  collectionId: string,
  host: string,
  page: number,
  fetcher: typeof fetch,
): Promise<{ postings: unknown[]; count: number }> {
  const response = await fetcher(`https://api.getro.com/api/v2/collections/${collectionId}/search/jobs`, {
    method: "POST",
    headers: {
      ...DEFAULT_UPSTREAM_HEADERS,
      "Content-Type": "application/json",
      referer: `https://${host}/`,
    },
    body: JSON.stringify({ hitsPerPage: HITS_PER_PAGE, page, filters: { page }, query: "" }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const payload = await readBoundedJson(response);
  const parsed = getroResponseSchema.safeParse(payload);
  if (!parsed.success) throw new BoardRequestError(false, { stage: "shape" });
  return {
    postings: parsed.data.results.jobs,
    count: typeof parsed.data.results.count === "number" ? parsed.data.results.count : Infinity,
  };
}

/**
 * Fetches one 200-job page of Getro postings starting at `startOffset`
 * (0, 200, 400, …), newest-first, and returns the normalized jobs plus the
 * network-wide `count` so the caller can compute pagination continuation.
 */
export async function fetchGetroBatch(
  host: string,
  startOffset = 0,
  fetcher: typeof fetch = fetch,
): Promise<{ jobs: RawIngestedJob[]; count: number }> {
  const safeHost = normalizePublicHostname(host);
  if (!safeHost) throw new BoardRequestError(false, { stage: "host" });
  const collectionId = await resolveGetroCollectionId(safeHost, fetcher);

  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();
  let count = Infinity;
  const startPage = Math.floor(startOffset / HITS_PER_PAGE);
  const pages = Math.ceil(200 / HITS_PER_PAGE);

  for (let page = startPage; page < startPage + pages; page++) {
    if (count !== Infinity && page * HITS_PER_PAGE >= count) break;
    const pageResult = await fetchGetroPage(collectionId, safeHost, page, fetcher);
    count = pageResult.count;
    if (pageResult.postings.length === 0) break;

    for (const entry of pageResult.postings) {
      const job = normalizeGetroJob(entry, safeHost);
      if (!job || !job.externalJobId) continue;
      if (seen.has(job.externalJobId)) continue;
      seen.add(job.externalJobId);
      jobs.push(job);
      if (jobs.length >= 200) break;
    }
    if (jobs.length >= 200) break;
  }

  return { jobs: jobs.slice(0, 200), count };
}

/**
 * Fetches up to `maxJobs` newest Getro postings for a vanity host (e.g.
 * `jobs.accel.com`), resolving the collection id first.
 */
export async function fetchGetroJobs(host: string, maxJobs = 200, fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  const { jobs } = await fetchGetroBatch(host, 0, fetcher);
  return jobs.slice(0, maxJobs);
}
