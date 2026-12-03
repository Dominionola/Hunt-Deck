import { z } from "zod";
import {
  DEFAULT_UPSTREAM_HEADERS,
  plainJobText,
  readBoundedJson,
  safeHttpsUrl,
} from "./publicBoard";
import type { RawIngestedJob } from "./types";
import { extractTechStack } from "../techStackExtractor";
import { resolveDisplayCompanyName } from "@/services/contacts/contactIntelligenceService";

const ARBEITNOW_API_ENDPOINT = "https://www.arbeitnow.com/api/job-board-api";

const arbeitnowItemSchema = z
  .object({
    slug: z.string().min(1),
    company_name: z.string().min(1).max(200),
    title: z.string().min(1).max(300),
    description: z.string().max(250000),
    remote: z.boolean().optional(),
    url: z.string().min(1),
    tags: z.array(z.string()).optional(),
    job_types: z.array(z.string()).optional(),
    location: z.string().max(200).nullish(),
    created_at: z.number().int().positive().optional(),
  })
  .passthrough();

const arbeitnowResponseSchema = z.object({
  data: z.array(z.unknown()).max(200),
});

export type ArbeitnowNormalizedJob = RawIngestedJob & {
  provider: "arbeitnow";
  techStack: string[];
};

export function normalizeArbeitnowItem(entry: unknown): ArbeitnowNormalizedJob | null {
  const parsed = arbeitnowItemSchema.safeParse(entry);
  if (!parsed.success) return null;
  const item = parsed.data;

  const applicationUrl = safeHttpsUrl(item.url);
  if (!applicationUrl) return null;

  const description = plainJobText(item.description);
  if (description.length < 20) return null;

  const title = plainJobText(item.title).slice(0, 300);
  const company = resolveDisplayCompanyName(item.company_name.trim(), description).slice(0, 200);
  if (!title || !company) return null;

  const location = item.location?.trim() || (item.remote ? "Remote" : "International");
  const remoteType: RawIngestedJob["remoteType"] = item.remote
    ? "REMOTE_ONLY"
    : /\bhybrid\b/i.test(`${title} ${location}`)
      ? "HYBRID"
      : "ANY";

  const postedAt = item.created_at ? new Date(item.created_at * 1000) : new Date();

  return {
    provider: "arbeitnow",
    title,
    company,
    description,
    location,
    remoteType,
    atsPlatform: "OTHER",
    applicationUrl,
    externalJobId: item.slug,
    postedAt: Number.isNaN(postedAt.getTime()) ? new Date() : postedAt,
    sourceUrl: ARBEITNOW_API_ENDPOINT,
    techStack: extractTechStack(title, `${description} ${(item.tags ?? []).join(" ")}`),
  };
}

export async function fetchArbeitnowJobs(options: {
  query?: string;
  geo?: string;
  limit?: number;
}): Promise<{
  provider: "arbeitnow";
  totalAvailable: number;
  nextCursor: string | null;
  hasMore: boolean;
  items: ArbeitnowNormalizedJob[];
}> {
  const response = await fetch(ARBEITNOW_API_ENDPOINT, {
    headers: DEFAULT_UPSTREAM_HEADERS,
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await readBoundedJson(response);
  const parsed = arbeitnowResponseSchema.parse(payload);

  const qLower = options.query?.trim().toLowerCase() ?? "";
  const geoLower = options.geo?.trim().toLowerCase() ?? "";

  const normalized = parsed.data
    .map(normalizeArbeitnowItem)
    .filter((item): item is ArbeitnowNormalizedJob => item !== null)
    .filter((item) => {
      const hay = `${item.title} ${item.company} ${item.location ?? ""} ${item.description}`.toLowerCase();
      if (qLower && !hay.includes(qLower)) return false;
      if (geoLower && !hay.includes(geoLower)) return false;
      return true;
    });

  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
  return {
    provider: "arbeitnow",
    totalAvailable: normalized.length,
    nextCursor: null,
    hasMore: false,
    items: normalized.slice(0, limit),
  };
}
