import { createHash } from "node:crypto";
import { z } from "zod";
import {
  BoardRequestError,
  DEFAULT_UPSTREAM_HEADERS,
  plainJobText,
  readBoundedJson,
  safeHttpsUrl,
} from "./publicBoard";
import { extractServerData, normalizePublicHostname, readBoundedText, toDate } from "./portfolioBoardsCommon";
import type { RawIngestedJob } from "./types";

/**
 * Consider job-board ingestion (VC "talent network" portfolio boards).
 *
 * Consider powers Sequoia's board (`jobs.sequoiacap.com`) and other funds. Its
 * data comes from a same-origin JSON endpoint that requires a CSRF handshake:
 *
 *   1. GET  https://{host}/jobs  -> Set-Cookie + `window.serverInitialData`
 *      carrying a top-level `csrfToken` and `board: { id, isParent }`.
 *   2. POST https://{host}/api-boards/search-jobs
 *      headers: Cookie, x-csrf-token, referer
 *      body: {"meta":{"size":N,"sequence":<cursor>},
 *             "board":{"id":<id>,"isParent":true},
 *             "query":{"promoteFeatured":true}}
 *      -> { jobs: [ {title,url,applyUrl,companyName,locations[],timeStamp,
 *           remote,hybrid,jobId,...} ], total, meta: { sequence } }
 *
 * `url`/`applyUrl` is the portfolio company's first-party ATS link; the listing
 * has no description, so the description is synthesized.
 */

const SEARCH_SIZE = 200;

export interface ConsiderSession {
  cookie: string | null;
  csrfToken: string | null;
  boardId: string | null;
}

/** Performs the anonymous GET `/jobs` handshake and reads the CSRF token + board id. */
export async function acquireConsiderSession(host: string, fetcher: typeof fetch = fetch): Promise<ConsiderSession> {
  const response = await fetcher(`https://${host}/jobs`, {
    headers: { accept: "text/html,*/*", "user-agent": DEFAULT_UPSTREAM_HEADERS["User-Agent"] },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const html = await readBoundedText(response);

  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : (response.headers.get("set-cookie") ?? "").split(/,(?=\s*\w+=)/).filter(Boolean);
  const cookie = setCookies.map((value) => value.split(";")[0].trim()).filter(Boolean).join("; ") || null;

  const data = extractServerData(html, "serverInitialData");
  const csrfToken =
    typeof data?.csrfToken === "string" && data.csrfToken.length >= 8 ? data.csrfToken : null;
  const board =
    (data?.board as { id?: unknown } | null | undefined) ??
    null;
  const boardId =
    typeof board?.id === "string" && board.id.trim()
      ? board.id.trim()
      : typeof data?.fixedBoard === "string" && data.fixedBoard.trim()
        ? data.fixedBoard.trim()
        : null;

  return { cookie, csrfToken, boardId };
}

const considerJobSchema = z
  .object({
    title: z.string().min(1).max(300),
    companyName: z.string().min(1).max(300).nullish(),
    locations: z.array(z.string().max(500)).max(100).optional(),
    normalizedLocations: z
      .array(z.object({ label: z.string().nullish(), value: z.string().nullish() }).passthrough())
      .max(100)
      .optional(),
    url: z.string().max(2000).nullish(),
    applyUrl: z.string().max(2000).nullish(),
    remote: z.boolean().nullish(),
    hybrid: z.boolean().nullish(),
    timeStamp: z.union([z.string(), z.number()]).nullish(),
    jobId: z.string().min(1).max(200).nullish(),
  })
  .passthrough();

const considerResponseSchema = z
  .object({
    jobs: z.array(z.unknown()).max(1000).optional(),
    total: z.number().int().nonnegative().optional(),
    meta: z.object({ sequence: z.string().optional() }).passthrough().optional(),
  })
  .passthrough();

/** Maps one Consider posting to a `RawIngestedJob`, or `null` if unusable. */
export function normalizeConsiderJob(entry: unknown, host: string): RawIngestedJob | null {
  const parsed = considerJobSchema.safeParse(entry);
  if (!parsed.success) return null;
  const job = parsed.data;

  const title = plainJobText(job.title).trim();
  if (!title) return null;
  const company = job.companyName?.trim() || "";
  const url = safeHttpsUrl(job.url?.trim() || job.applyUrl?.trim() || "");
  if (!url) return null;

  const directLocations = (job.locations ?? []).filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const normalizedLocations = (job.normalizedLocations ?? [])
    .map((item) => item.label || item.value)
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const location =
    [...new Set([...directLocations, ...normalizedLocations])].join(", ") || (job.remote ? "Remote" : undefined);

  const remoteType: RawIngestedJob["remoteType"] = job.remote ? "REMOTE_ONLY" : job.hybrid ? "HYBRID" : "ANY";
  const externalJobId =
    job.jobId?.trim() || `consider:${createHash("sha256").update(url).digest("hex").slice(0, 24)}`;
  const description = [title, location ? `Location: ${location}` : null].filter(Boolean).join(" — ");

  return {
    title,
    company,
    description,
    location,
    remoteType,
    atsPlatform: "CONSIDER",
    applicationUrl: url,
    externalJobId,
    postedAt: toDate(job.timeStamp),
    sourceUrl: `https://${host}/jobs`,
  };
}

/**
 * Fetches one 200-job page of Consider postings starting at `startOffset`
 * (0, 200, 400, …), newest-first, performing the CSRF handshake first and
 * walking the `meta.sequence` cursor until it has collected `startOffset + 200`
 * postings. Returns the sliced page plus the network-wide `total`.
 */
export async function fetchConsiderBatch(
  host: string,
  startOffset = 0,
  fetcher: typeof fetch = fetch,
): Promise<{ jobs: RawIngestedJob[]; total: number }> {
  const safeHost = normalizePublicHostname(host);
  if (!safeHost) throw new BoardRequestError(false, { stage: "host" });

  const { cookie, csrfToken, boardId } = await acquireConsiderSession(safeHost, fetcher);
  if (!csrfToken || !boardId) throw new BoardRequestError(false, { stage: "shape" });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    accept: "application/json",
    referer: `https://${safeHost}/jobs`,
    "x-csrf-token": csrfToken,
  };
  if (cookie) headers.cookie = cookie;

  const collected: RawIngestedJob[] = [];
  const seen = new Set<string>();
  let total = 0;
  let sequence: string | null = null;
  const target = startOffset + 200;

  for (let page = 0; collected.length < target; page++) {
    const body = {
      meta: sequence ? { size: SEARCH_SIZE, sequence } : { size: SEARCH_SIZE },
      board: { id: boardId, isParent: true },
      query: { promoteFeatured: true },
    };
    const response = await fetcher(`https://${safeHost}/api-boards/search-jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const payload = await readBoundedJson(response);
    const parsed = considerResponseSchema.safeParse(payload);
    if (!parsed.success) throw new BoardRequestError(false, { stage: "shape" });

    if (typeof parsed.data.total === "number") total = parsed.data.total;
    const pageJobs = parsed.data.jobs ?? [];
    for (const entry of pageJobs) {
      const job = normalizeConsiderJob(entry, safeHost);
      if (!job || !job.externalJobId) continue;
      if (seen.has(job.externalJobId)) continue;
      seen.add(job.externalJobId);
      collected.push(job);
      if (collected.length >= target) break;
    }

    const next = parsed.data.meta?.sequence ?? null;
    if (pageJobs.length < SEARCH_SIZE || !next || next === sequence) break;
    sequence = next;
  }

  return { jobs: collected.slice(startOffset, startOffset + 200), total };
}

/**
 * Fetches up to `maxJobs` newest Consider postings for a vanity host (e.g.
 * `jobs.sequoiacap.com`).
 */
export async function fetchConsiderJobs(host: string, maxJobs = 200, fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  const { jobs } = await fetchConsiderBatch(host, 0, fetcher);
  return jobs.slice(0, maxJobs);
}
