import { z } from "zod";
import {
  DEFAULT_UPSTREAM_HEADERS,
  plainJobText,
  readBoundedJson,
  safeHttpsUrl,
} from "./publicBoard";
import type { RawIngestedJob } from "./types";

const safeSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9-]+$/i, "Invalid board slug");

const workableJobSchema = z
  .object({
    shortcode: z.string().min(1),
    title: z.string().min(1).max(300),
    remote: z.boolean().optional(),
    published: z.string().optional(),
    url: z.string().optional(),
    location: z
      .object({
        city: z.string().nullish(),
        region: z.string().nullish(),
        country: z.string().nullish(),
      })
      .nullish(),
    department: z.array(z.string()).optional(),
    workplace: z.string().nullish(),
  })
  .passthrough();

const workableResponseSchema = z.object({
  results: z.array(z.unknown()).max(300),
});

export function normalizeWorkableJob(
  entry: unknown,
  boardSlug: string
): RawIngestedJob | null {
  const parsed = workableJobSchema.safeParse(entry);
  if (!parsed.success) return null;
  const item = parsed.data;

  const applicationUrl =
    safeHttpsUrl(item.url) ??
    `https://apply.workable.com/${encodeURIComponent(boardSlug)}/j/${encodeURIComponent(item.shortcode)}/`;

  const locParts = [
    item.location?.city,
    item.location?.region,
    item.location?.country,
  ].filter((part): part is string => Boolean(part && part.trim()));
  const location = locParts.join(", ") || (item.remote ? "Remote" : undefined);

  const remoteType: RawIngestedJob["remoteType"] =
    item.remote || item.workplace?.toLowerCase() === "remote"
      ? "REMOTE_ONLY"
      : item.workplace?.toLowerCase() === "hybrid"
        ? "HYBRID"
        : item.workplace?.toLowerCase() === "on_site"
          ? "ONSITE"
          : "ANY";

  const dept = item.department?.filter(Boolean).join(", ");
  const description = [
    `${item.title} at ${boardSlug}`,
    dept ? `Department: ${dept}` : "",
    location ? `Location: ${location}` : "",
  ]
    .filter(Boolean)
    .join(". ");

  const postedAt = item.published ? new Date(item.published) : new Date();

  return {
    title: plainJobText(item.title).slice(0, 300),
    company: boardSlug,
    description,
    location,
    remoteType,
    atsPlatform: "WORKABLE",
    applicationUrl,
    externalJobId: `workable:${boardSlug}:${item.shortcode}`,
    postedAt: Number.isNaN(postedAt.getTime()) ? new Date() : postedAt,
    sourceUrl: `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(boardSlug)}/jobs`,
  };
}

export async function fetchWorkableBoard(boardSlug: string, fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  const slug = safeSlugSchema.parse(boardSlug);
  const endpoint = `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(slug)}/jobs`;
  const response = await fetcher(endpoint, {
    method: "POST",
    headers: { ...DEFAULT_UPSTREAM_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ query: "", location: [], department: [], worktype: [], remote: [] }),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await readBoundedJson(response);
  const parsed = workableResponseSchema.parse(payload);
  return parsed.results
    .map((entry) => normalizeWorkableJob(entry, slug))
    .filter((job): job is RawIngestedJob => job !== null);
}

const smartRecruitersItemSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(300),
    releasedDate: z.string().optional(),
    company: z.object({ name: z.string().optional() }).nullish(),
    location: z
      .object({
        city: z.string().nullish(),
        region: z.string().nullish(),
        country: z.string().nullish(),
        remote: z.boolean().optional(),
      })
      .nullish(),
    department: z.object({ label: z.string().nullish() }).nullish(),
    ref: z.string().optional(),
  })
  .passthrough();

const smartRecruitersResponseSchema = z.object({
  content: z.array(z.unknown()).max(300),
});

export function normalizeSmartRecruitersJob(
  entry: unknown,
  boardSlug: string
): RawIngestedJob | null {
  const parsed = smartRecruitersItemSchema.safeParse(entry);
  if (!parsed.success) return null;
  const item = parsed.data;

  const applicationUrl =
    safeHttpsUrl(item.ref) ??
    `https://jobs.smartrecruiters.com/${encodeURIComponent(boardSlug)}/${encodeURIComponent(item.id)}`;

  const locParts = [
    item.location?.city,
    item.location?.region,
    item.location?.country?.toUpperCase(),
  ].filter((part): part is string => Boolean(part && part.trim()));
  const location = locParts.join(", ") || (item.location?.remote ? "Remote" : undefined);

  const company = item.company?.name?.trim() || boardSlug;
  const dept = item.department?.label?.trim();
  const description = [
    `${item.name} at ${company}`,
    dept ? `Department: ${dept}` : "",
    location ? `Location: ${location}` : "",
  ]
    .filter(Boolean)
    .join(". ");

  const postedAt = item.releasedDate ? new Date(item.releasedDate) : new Date();

  return {
    title: plainJobText(item.name).slice(0, 300),
    company,
    description,
    location,
    remoteType: item.location?.remote ? "REMOTE_ONLY" : "ANY",
    atsPlatform: "SMARTRECRUITERS",
    applicationUrl,
    externalJobId: `smartrecruiters:${boardSlug}:${item.id}`,
    postedAt: Number.isNaN(postedAt.getTime()) ? new Date() : postedAt,
    sourceUrl: `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(boardSlug)}/postings`,
  };
}

export async function fetchSmartRecruitersBoard(boardSlug: string, fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  const slug = safeSlugSchema.parse(boardSlug);
  const endpoint = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100`;
  const response = await fetcher(endpoint, {
    headers: DEFAULT_UPSTREAM_HEADERS,
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await readBoundedJson(response);
  const parsed = smartRecruitersResponseSchema.parse(payload);
  return parsed.content
    .map((entry) => normalizeSmartRecruitersJob(entry, slug))
    .filter((job): job is RawIngestedJob => job !== null);
}

const recruiteeOfferSchema = z
  .object({
    id: z.union([z.number().int(), z.string().min(1)]),
    title: z.string().min(1).max(300),
    description: z.string().max(250000).optional(),
    careers_url: z.string().optional(),
    location: z.string().max(300).nullish(),
    remote: z.boolean().optional(),
    hybrid: z.boolean().optional(),
    published_at: z.string().nullish(),
  })
  .passthrough();

const recruiteeResponseSchema = z.object({
  offers: z.array(z.unknown()).max(300),
});

export function normalizeRecruiteeOffer(
  entry: unknown,
  boardSlug: string
): RawIngestedJob | null {
  const parsed = recruiteeOfferSchema.safeParse(entry);
  if (!parsed.success) return null;
  const item = parsed.data;

  const applicationUrl =
    safeHttpsUrl(item.careers_url) ??
    `https://${encodeURIComponent(boardSlug)}.recruitee.com/o/${encodeURIComponent(String(item.id))}`;

  const description =
    plainJobText(item.description ?? "") || `${item.title} at ${boardSlug}`;

  const remoteType: RawIngestedJob["remoteType"] = item.remote
    ? "REMOTE_ONLY"
    : item.hybrid
      ? "HYBRID"
      : "ANY";

  const postedAt = item.published_at ? new Date(item.published_at) : new Date();

  return {
    title: plainJobText(item.title).slice(0, 300),
    company: boardSlug,
    description,
    location: item.location?.trim() || (item.remote ? "Remote" : undefined),
    remoteType,
    atsPlatform: "RECRUITEE",
    applicationUrl,
    externalJobId: `recruitee:${boardSlug}:${item.id}`,
    postedAt: Number.isNaN(postedAt.getTime()) ? new Date() : postedAt,
    sourceUrl: `https://${encodeURIComponent(boardSlug)}.recruitee.com/api/offers/`,
  };
}

export async function fetchRecruiteeBoard(boardSlug: string, fetcher: typeof fetch = fetch): Promise<RawIngestedJob[]> {
  const slug = safeSlugSchema.parse(boardSlug);
  const endpoint = `https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`;
  const response = await fetcher(endpoint, {
    headers: DEFAULT_UPSTREAM_HEADERS,
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await readBoundedJson(response);
  const parsed = recruiteeResponseSchema.parse(payload);
  return parsed.offers
    .map((entry) => normalizeRecruiteeOffer(entry, slug))
    .filter((job): job is RawIngestedJob => job !== null);
}
