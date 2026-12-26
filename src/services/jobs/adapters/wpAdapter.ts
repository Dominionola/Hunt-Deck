import { z } from "zod";
import { decodeHtmlEntities } from "@/services/jobs/externalJobExtractor";
import { BoardRequestError, DEFAULT_UPSTREAM_HEADERS, plainJobText, readBoundedJson, safeHttpsUrl } from "./publicBoard";
import { toDate } from "./portfolioBoardsCommon";
import type { RawIngestedJob } from "./types";

/**
 * WordPress REST career postings.
 *
 * Many employer career pages are WordPress sites whose jobs live in a
 * custom post type exposed via WP-JSON (e.g. Watu: type `jobs` with a
 * `job_country` taxonomy; Helium Health: type `app_career` with an
 * `app_career_location` taxonomy). Reverse-engineered 2026-12-25:
 *   GET {origin}/wp-json/wp/v2/types                     -> post-type registry
 *   GET {origin}/wp-json/wp/v2/{type}?per_page=25&page=N posts (title/content/link/date)
 *   GET {origin}/wp-json/wp/v2/{taxonomy}?per_page=100   id -> name terms
 */

const wpTypesSchema = z.record(
  z.string(),
  z.object({ slug: z.string(), taxonomies: z.array(z.string()).optional() }).passthrough(),
);

const wpTermSchema = z.object({ id: z.number(), name: z.string() }).passthrough();

const wpPostSchema = z
  .object({
    id: z.number(),
    date: z.string().nullish(),
    link: z.string().max(2000),
    title: z.object({ rendered: z.string() }).passthrough(),
    content: z.object({ rendered: z.string() }).passthrough().optional(),
  })
  .passthrough();

const JOB_TYPE_RE = /job|career|vacanc|opening|position/i;
const LOCATION_TAXONOMY_RE = /location|country|city|state|region/i;

async function fetchJson(url: string, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(url, {
    headers: { ...DEFAULT_UPSTREAM_HEADERS, accept: "application/json" },
    // WP hosts commonly redirect apex->www or add trailing slashes; the
    // origin comes from an already SSRF-validated career page URL.
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  return readBoundedJson(response);
}

async function fetchTermNames(origin: string, taxonomy: string, fetcher: typeof fetch): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  try {
    const payload = await fetchJson(`${origin}/wp-json/wp/v2/${taxonomy}?per_page=100`, fetcher);
    const terms = z.array(wpTermSchema).safeParse(payload);
    if (terms.success) for (const term of terms.data) names.set(term.id, term.name);
  } catch {
    // Location is best-effort; posts remain usable without term names.
  }
  return names;
}

/** Fetches all WP-REST career postings for an origin (WordPress sites only). */
export async function fetchWpJobs(originInput: string, company: string, fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  let origin: string;
  try {
    origin = new URL(originInput).origin;
  } catch {
    throw new BoardRequestError(false, { stage: "host" });
  }

  const typesPayload = await fetchJson(`${origin}/wp-json/wp/v2/types`, fetcher);
  const types = wpTypesSchema.safeParse(typesPayload);
  if (!types.success) throw new BoardRequestError(false, { stage: "shape" });
  const jobTypes = Object.entries(types.data)
    .filter(([slug]) => JOB_TYPE_RE.test(slug))
    .slice(0, 2);
  if (jobTypes.length === 0) throw new BoardRequestError(false, { stage: "shape" });

  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();

  for (const [slug, typeDef] of jobTypes) {
    const locationTaxonomy = (typeDef.taxonomies ?? []).find((t) => LOCATION_TAXONOMY_RE.test(t));
    const termNames = locationTaxonomy ? await fetchTermNames(origin, locationTaxonomy, fetcher) : new Map<number, string>();

    for (let page = 1; page <= 5; page++) {
      let payload: unknown;
      try {
        payload = await fetchJson(`${origin}/wp-json/wp/v2/${slug}?per_page=25&page=${page}`, fetcher);
      } catch (error) {
        // WP answers page-beyond-end with 400 rest_post_invalid_page_number.
        if (page > 1 && error instanceof BoardRequestError && error.details?.status === 400) break;
        throw error;
      }
      const posts = z.array(z.unknown()).safeParse(payload);
      if (!posts.success) throw new BoardRequestError(false, { stage: "shape" });
      if (posts.data.length === 0) break;

      for (const entry of posts.data) {
        const parsed = wpPostSchema.safeParse(entry);
        if (!parsed.success) continue;
        const post = parsed.data;
        const title = plainJobText(decodeHtmlEntities(post.title.rendered)).trim();
        const url = safeHttpsUrl(post.link);
        const description = plainJobText(decodeHtmlEntities(post.content?.rendered ?? "")).trim();
        if (!title || !url || !description) continue;

        let location: string | undefined;
        if (locationTaxonomy) {
          const ids = (entry as Record<string, unknown>)[locationTaxonomy];
          if (Array.isArray(ids)) {
            location = ids
              .map((id) => (typeof id === "number" ? termNames.get(id) : undefined))
              .filter(Boolean)
              .join(", ") || undefined;
          }
        }

        const externalJobId = `${slug}:${post.id}`;
        if (seen.has(externalJobId)) continue;
        seen.add(externalJobId);
        jobs.push({
          title,
          company: company.slice(0, 200),
          description,
          location,
          remoteType: /remote/i.test(location ?? "") ? "REMOTE_ONLY" : "ANY",
          atsPlatform: "OTHER",
          applicationUrl: url,
          externalJobId,
          postedAt: toDate(post.date),
          sourceUrl: `${origin}/wp-json/wp/v2/${slug}`,
        });
        if (jobs.length >= 300) return jobs;
      }
      if (posts.data.length < 25) break;
    }
  }
  return jobs;
}
