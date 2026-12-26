import { DEFAULT_UPSTREAM_HEADERS, plainJobText, safeHttpsUrl } from "./publicBoard";
import { readBoundedText, toDate } from "./portfolioBoardsCommon";
import { decodeHtmlEntities } from "@/services/jobs/externalJobExtractor";
import { extractTechStack } from "../techStackExtractor";
import { resolveDisplayCompanyName } from "@/services/contacts/contactIntelligenceService";
import type { RawIngestedJob } from "./types";

/**
 * We Work Remotely RSS ingestion.
 *
 * The all-jobs RSS feed (https://weworkremotely.com/remote-jobs.rss) is
 * public and itemised: <title>Company: Role</title>, <link>, <guid>,
 * <pubDate>, <description> (HTML), <category>, and a custom <region>.
 * Verified live 2026-12-26 (100 items). Category feeds exist too but
 * rate-limit quickly, so the adapter reads the main feed and filters
 * the optional query client-side.
 */

const WWR_RSS_ENDPOINT = "https://weworkremotely.com/remote-jobs.rss";

export type WeWorkRemotelyNormalizedJob = RawIngestedJob & {
  provider: "weworkremotely";
  techStack: string[];
};

function tagText(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  if (!match) return "";
  return match[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

/** Splits WWR's "Company: Role" item titles (prefix bounded to avoid eating real colons). */
export function splitWwrTitle(rawTitle: string): { company: string | null; title: string } {
  const idx = rawTitle.indexOf(": ");
  if (idx > 0 && idx <= 48 && !rawTitle.slice(0, idx).includes(",")) {
    return { company: rawTitle.slice(0, idx).trim(), title: rawTitle.slice(idx + 2).trim() };
  }
  return { company: null, title: rawTitle.trim() };
}

/** Parses one RSS <item> block into a normalized job, or null if unusable. */
export function normalizeWwrItem(block: string): WeWorkRemotelyNormalizedJob | null {
  const applicationUrl = safeHttpsUrl(decodeHtmlEntities(tagText(block, "link")));
  if (!applicationUrl) return null;

  const { company: titleCompany, title: rawTitle } = splitWwrTitle(decodeHtmlEntities(tagText(block, "title")));
  const title = plainJobText(rawTitle).slice(0, 300);
  const description = plainJobText(decodeHtmlEntities(tagText(block, "description")));
  if (!title || description.length < 20) return null;

  const company = resolveDisplayCompanyName((titleCompany ?? "We Work Remotely").trim(), description).slice(0, 200);
  if (!company) return null;

  const location = plainJobText(decodeHtmlEntities(tagText(block, "region"))) || "Worldwide";
  const guid = decodeHtmlEntities(tagText(block, "guid"));
  const externalJobId = (guid.split("/").filter(Boolean).pop() || applicationUrl).slice(0, 500);
  const category = plainJobText(decodeHtmlEntities(tagText(block, "category")));

  return {
    provider: "weworkremotely",
    title,
    company,
    description,
    location,
    remoteType: "REMOTE_ONLY",
    atsPlatform: "OTHER",
    applicationUrl,
    externalJobId,
    postedAt: toDate(tagText(block, "pubDate")) ?? new Date(),
    sourceUrl: WWR_RSS_ENDPOINT,
    techStack: extractTechStack(title, `${description} ${category}`),
  };
}

/** Parses a WWR RSS document into normalized jobs. */
export function parseWwrFeed(xml: string): WeWorkRemotelyNormalizedJob[] {
  const jobs: WeWorkRemotelyNormalizedJob[] = [];
  const seen = new Set<string>();
  for (const block of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const job = normalizeWwrItem(block[1]!);
    if (!job?.externalJobId || seen.has(job.externalJobId)) continue;
    seen.add(job.externalJobId);
    jobs.push(job);
  }
  return jobs;
}

export async function fetchWeWorkRemotelyJobs(options: {
  query?: string;
  limit?: number;
}): Promise<{
  provider: "weworkremotely";
  totalAvailable: number;
  nextCursor: string | null;
  hasMore: boolean;
  items: WeWorkRemotelyNormalizedJob[];
}> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
  const response = await fetch(WWR_RSS_ENDPOINT, {
    headers: { ...DEFAULT_UPSTREAM_HEADERS, accept: "application/rss+xml, text/xml" },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  const xml = await readBoundedText(response);

  let items = parseWwrFeed(xml);
  const query = options.query?.trim().toLowerCase();
  if (query) {
    items = items.filter((i) =>
      `${i.title} ${i.company} ${i.description}`.toLowerCase().includes(query)
    );
  }

  return {
    provider: "weworkremotely",
    totalAvailable: items.length,
    nextCursor: null,
    hasMore: false,
    items: items.slice(0, limit),
  };
}
