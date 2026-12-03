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

const REMOTIVE_API_ENDPOINT = "https://remotive.com/api/remote-jobs";

const remotiveItemSchema = z
  .object({
    id: z.union([z.number().int(), z.string().min(1)]),
    url: z.string().min(1),
    title: z.string().min(1).max(300),
    company_name: z.string().min(1).max(200),
    category: z.string().max(150).nullish(),
    job_type: z.string().max(100).nullish(),
    publication_date: z.string().nullish(),
    candidate_required_location: z.string().max(250).nullish(),
    salary: z.string().max(150).nullish(),
    description: z.string().max(250000),
  })
  .passthrough();

const remotiveResponseSchema = z.object({
  "job-count": z.number().int().nonnegative().optional(),
  jobs: z.array(z.unknown()).max(200),
});

export type RemotiveNormalizedJob = RawIngestedJob & {
  provider: "remotive";
  techStack: string[];
};

export function normalizeRemotiveItem(entry: unknown): RemotiveNormalizedJob | null {
  const parsed = remotiveItemSchema.safeParse(entry);
  if (!parsed.success) return null;
  const item = parsed.data;

  const applicationUrl = safeHttpsUrl(item.url);
  if (!applicationUrl) return null;

  const description = plainJobText(item.description);
  if (description.length < 20) return null;

  const title = plainJobText(item.title).slice(0, 300);
  const company = resolveDisplayCompanyName(item.company_name.trim(), description).slice(0, 200);
  if (!title || !company) return null;

  const location = item.candidate_required_location?.trim() || "Worldwide";
  const postedAt = item.publication_date ? new Date(item.publication_date) : new Date();

  return {
    provider: "remotive",
    title,
    company,
    description,
    location,
    remoteType: "REMOTE_ONLY",
    atsPlatform: "OTHER",
    applicationUrl,
    externalJobId: String(item.id),
    postedAt: Number.isNaN(postedAt.getTime()) ? new Date() : postedAt,
    sourceUrl: REMOTIVE_API_ENDPOINT,
    techStack: extractTechStack(title, `${description} ${item.category ?? ""}`),
  };
}

export async function fetchRemotiveJobs(options: {
  query?: string;
  limit?: number;
}): Promise<{
  provider: "remotive";
  totalAvailable: number;
  nextCursor: string | null;
  hasMore: boolean;
  items: RemotiveNormalizedJob[];
}> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
  const params = new URLSearchParams({ limit: String(limit) });
  if (options.query?.trim()) {
    params.set("search", options.query.trim());
  }

  const response = await fetch(`${REMOTIVE_API_ENDPOINT}?${params}`, {
    headers: DEFAULT_UPSTREAM_HEADERS,
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await readBoundedJson(response);
  const parsed = remotiveResponseSchema.parse(payload);

  const normalized = parsed.jobs
    .map(normalizeRemotiveItem)
    .filter((item): item is RemotiveNormalizedJob => item !== null);

  return {
    provider: "remotive",
    totalAvailable: parsed["job-count"] ?? normalized.length,
    nextCursor: null,
    hasMore: false,
    items: normalized.slice(0, limit),
  };
}
