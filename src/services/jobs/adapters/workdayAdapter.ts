import { z } from "zod";
import {
  BoardRequestError,
  DEFAULT_UPSTREAM_HEADERS,
  plainJobText,
  readBoundedJson,
  safeHttpsUrl,
} from "./publicBoard";
import type { RawIngestedJob } from "./types";

/**
 * Workday external career-site ingestion.
 *
 * Reverse-engineered from a captured browser session against
 * `https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite`:
 *
 *   POST https://{tenant}.wd{n}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
 *   Content-Type: application/json
 *   Body: {"appliedFacets":{},"limit":20,"offset":0,"searchText":""}
 *
 *   Response: { "total": 2000, "jobPostings": [ { "title", "externalPath",
 *     "locationsText", "postedOn", "bulletFields": ["JR..."] } ] }
 *
 *   GET https://{tenant}.wd{n}.myworkdayjobs.com/wday/cxs/{tenant}/{site}{externalPath}
 *   Response: { "jobPostingInfo": { "jobDescription", "location",
 *     "additionalLocations", "startDate", "externalUrl" } }
 *
 * The search endpoint is public (no CSRF/session required for the anonymous
 * listing) and paginates by `limit`/`offset`, 20 rows per page. The detail
 * endpoint enriches each posting with its full HTML description and locations;
 * failures fall back gracefully to the search-level summary.
 */

const WORKDAY_BOARD_RE = /^([a-z0-9-]+\.wd\d+\.myworkdayjobs\.com)\/([a-z0-9_-]{1,80})$/i;
const WORKDAY_EXTERNAL_PATH_RE = /^\/job\/[a-z0-9._~:/@!$&'()*+,;=-]+$/i;

export const WORKDAY_SEARCH_LIMIT = 20;
export const WORKDAY_BATCH_SIZE = 200;
export const WORKDAY_DETAIL_CONCURRENCY = 5;

export interface WorkdayBoard {
  /** Canonical sharded host, e.g. `nvidia.wd5.myworkdayjobs.com`. */
  host: string;
  /** Workday tenant, derived from the host's first label, e.g. `nvidia`. */
  tenant: string;
  /** Career site name, e.g. `NVIDIAExternalCareerSite`. */
  site: string;
}

/** Parses a Workday board identifier of the form `<tenant>.wd<n>.myworkdayjobs.com/<site>`. */
export function parseWorkdayBoard(board: string): WorkdayBoard | null {
  const match = WORKDAY_BOARD_RE.exec(board.trim().toLowerCase());
  if (!match) return null;
  const host = match[1];
  const site = match[2];
  const tenant = host.split(".")[0];
  if (!tenant) return null;
  return { host, tenant, site };
}

const workdayPostingSchema = z
  .object({
    title: z.string().min(1).max(300),
    externalPath: z.string().min(1).max(1000).optional(),
    locationsText: z.string().max(500).nullish(),
    postedOn: z.string().max(100).nullish(),
    bulletFields: z.array(z.string().max(200)).max(20).optional(),
  })
  .passthrough();

const workdaySearchResponseSchema = z.object({
  total: z.number().int().nonnegative(),
  jobPostings: z.array(z.unknown()).max(1000),
});

export interface WorkdaySearchPage {
  total: number;
  postings: unknown[];
}

/** Fetches one page of the public Workday job search endpoint. */
export async function fetchWorkdaySearchPage(
  board: WorkdayBoard,
  offset: number,
  fetcher: typeof fetch = fetch,
): Promise<WorkdaySearchPage> {
  const url = `https://${board.host}/wday/cxs/${board.tenant}/${board.site}/jobs`;
  const response = await fetcher(url, {
    method: "POST",
    headers: { ...DEFAULT_UPSTREAM_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ appliedFacets: {}, limit: WORKDAY_SEARCH_LIMIT, offset, searchText: "" }),
    signal: AbortSignal.timeout(15000),
  });
  const payload = await readBoundedJson(response);
  const parsed = workdaySearchResponseSchema.safeParse(payload);
  if (!parsed.success) throw new BoardRequestError(false, { stage: "shape" });
  return { total: parsed.data.total, postings: parsed.data.jobPostings };
}

function parseWorkdayPostedOn(text: string | null | undefined): Date | undefined {
  if (!text) return undefined;
  const value = text.trim().toLowerCase();
  if (!value.startsWith("posted")) return undefined;
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  if (value.includes("today")) return new Date(now);
  if (value.includes("yesterday")) return new Date(now - DAY_MS);
  const days = value.match(/^posted\s+(\d{1,3})(?:\+)?\s+days?\s+ago$/);
  if (days) {
    const n = Number(days[1]);
    if (Number.isFinite(n) && n >= 0 && n <= 3650) return new Date(now - n * DAY_MS);
  }
  return undefined;
}

export interface WorkdayJobDetail {
  description?: string;
  location?: string;
  externalUrl?: string;
  postedAt?: Date;
}

export interface WorkdayNormalizedEntry {
  job: RawIngestedJob;
  externalPath?: string;
}

const workdayDetailResponseSchema = z
  .object({
    jobPostingInfo: z
      .object({
        jobDescription: z.string().max(250000).nullish(),
        location: z.string().max(500).nullish(),
        additionalLocations: z.array(z.string().max(500)).max(50).optional(),
        startDate: z.string().max(50).nullish(),
        externalUrl: z.string().max(2000).nullish(),
      })
      .passthrough(),
  })
  .passthrough();

/** Accepts only same-site `/job/...` paths without traversal, queries, or fragments. */
export function safeWorkdayExternalPath(candidate: string | null | undefined): string | null {
  if (!candidate || candidate.length > 1000) return null;
  if (candidate.includes("..") || !WORKDAY_EXTERNAL_PATH_RE.test(candidate)) return null;
  return candidate;
}

function sameHostHttpsUrl(candidate: string | null | undefined, host: string): string | null {
  const safe = safeHttpsUrl(candidate);
  if (!safe) return null;
  try {
    return new URL(safe).hostname.toLowerCase() === host.toLowerCase() ? safe : null;
  } catch {
    return null;
  }
}

function parseIsoDateOnly(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(trimmed)) return undefined;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Fetches and validates one Workday job-detail payload from the public CXS endpoint. */
export async function fetchWorkdayJobDetail(
  board: WorkdayBoard,
  externalPath: string,
  fetcher: typeof fetch = fetch,
): Promise<WorkdayJobDetail | null> {
  const safePath = safeWorkdayExternalPath(externalPath);
  if (!safePath) return null;

  const url = `https://${board.host}/wday/cxs/${board.tenant}/${board.site}${safePath}`;
  const response = await fetcher(url, {
    method: "GET",
    headers: DEFAULT_UPSTREAM_HEADERS,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const payload = await readBoundedJson(response);
  const parsed = workdayDetailResponseSchema.safeParse(payload);
  if (!parsed.success) return null;

  const info = parsed.data.jobPostingInfo;
  const cleanedDescription = info.jobDescription ? plainJobText(info.jobDescription) : "";
  const locations = [
    ...new Set(
      [info.location, ...(info.additionalLocations ?? [])]
        .filter((value): value is string => Boolean(value?.trim()))
        .map((value) => value.trim()),
    ),
  ];

  return {
    description: cleanedDescription.length >= 20 ? cleanedDescription : undefined,
    location: locations.length ? locations.join(" / ") : undefined,
    externalUrl: sameHostHttpsUrl(info.externalUrl, board.host) ?? undefined,
    postedAt: parseIsoDateOnly(info.startDate),
  };
}

/** Maps one Workday `jobPostings[]` entry plus its validated `externalPath`, or `null` if malformed. */
export function normalizeWorkdayJobEntry(entry: unknown, board: WorkdayBoard): WorkdayNormalizedEntry | null {
  const parsed = workdayPostingSchema.safeParse(entry);
  if (!parsed.success) return null;
  const item = parsed.data;

  const title = plainJobText(item.title).trim();
  if (!title) return null;

  const requisitionId = (item.bulletFields ?? []).map((field) => field.trim()).find((field) => field.length > 0);
  const pathFallbackId = item.externalPath?.split("/").filter(Boolean).pop();
  const externalJobId = requisitionId || pathFallbackId;
  if (!externalJobId) return null;

  const safePath = safeWorkdayExternalPath(item.externalPath);
  const baseUrl = `https://${board.host}/${board.site}`;
  const applicationUrl = (safePath ? safeHttpsUrl(`${baseUrl}${safePath}`) : null) ?? baseUrl;

  const location = item.locationsText?.trim() || undefined;
  const remoteType: RawIngestedJob["remoteType"] = /remote/i.test(location ?? "") ? "REMOTE_ONLY" : "ANY";
  const description = [title, location ? `Location: ${location}` : null].filter(Boolean).join(" — ");

  return {
    job: {
      title,
      company: board.tenant,
      description,
      location,
      remoteType,
      atsPlatform: "WORKDAY",
      applicationUrl,
      externalJobId,
      postedAt: parseWorkdayPostedOn(item.postedOn),
      sourceUrl: baseUrl,
    },
    externalPath: safePath ?? undefined,
  };
}

/** Maps one Workday `jobPostings[]` entry to a `RawIngestedJob`, or `null` if malformed. */
export function normalizeWorkdayJob(entry: unknown, board: WorkdayBoard): RawIngestedJob | null {
  return normalizeWorkdayJobEntry(entry, board)?.job ?? null;
}

/**
 * Enriches normalized Workday search entries with full descriptions and expanded
 * locations from the detail endpoint. Runs with bounded concurrency, stops issuing
 * further detail requests on 403/429, and falls back to the search summary per item.
 */
export async function enrichWorkdayJobs(
  entries: WorkdayNormalizedEntry[],
  board: WorkdayBoard,
  fetcher: typeof fetch = fetch,
  concurrency = WORKDAY_DETAIL_CONCURRENCY,
): Promise<RawIngestedJob[]> {
  const results = entries.map((entry) => entry.job);
  const limit = Math.max(1, Math.min(concurrency, 10));
  let cursor = 0;
  let rateLimited = false;

  const worker = async () => {
    while (!rateLimited) {
      const idx = cursor++;
      if (idx >= entries.length) return;
      const entry = entries[idx];
      if (!entry.externalPath) continue;
      try {
        const detail = await fetchWorkdayJobDetail(board, entry.externalPath, fetcher);
        if (!detail) continue;
        const base = entry.job;
        const location = detail.location ?? base.location;
        const remoteType: RawIngestedJob["remoteType"] =
          base.remoteType === "ANY" && /remote/i.test(location ?? "") ? "REMOTE_ONLY" : base.remoteType;
        results[idx] = {
          ...base,
          description: detail.description ?? base.description,
          location,
          remoteType,
          applicationUrl: detail.externalUrl ?? base.applicationUrl,
          postedAt: base.postedAt ?? detail.postedAt,
        };
      } catch (error) {
        if (
          error instanceof BoardRequestError &&
          (error.details?.status === 403 || error.details?.status === 429)
        ) {
          rateLimited = true;
          return;
        }
        // Individual detail fetch failure keeps the search-level summary.
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, entries.length) }, () => worker()));
  return results;
}
