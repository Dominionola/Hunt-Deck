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

const WWR_BOARD_HOST = /(^|\.)weworkremotely\.com$/i;
const NON_EMPLOYER_HOST = /(facebook\.com|twitter\.com|x\.com|linkedin\.com|instagram\.com|youtube\.com|youtu\.be|google\.com|googleapis\.com|gstatic\.com|imgix\.net|amazonaws\.com|w3\.org|substack\.com|bit\.ly|t\.me|apple\.com)/i;
const DIRECT_APPLY_TEXT = /(original job posting|original posting|original link|job posting|apply now|apply here|apply for this|application link|apply link|to apply)/i;
const DIRECT_ATS_HOST = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|breezy\.hr|recruitee\.com|teamtailor\.com|personio\.(de|com)|bamboohr\.com|jobvite\.com|icims\.com|taleo\.net|zohorecruit\.com|notion\.site|app\.notion\.com|typeform\.com|forms\.gle)/i;

function isGenericCareersIndex(url: URL): boolean {
  const p = url.pathname.replace(/\/+$/, "").toLowerCase();
  return /(\/careers|\/jobs|\/positions|\/openings|\/vacancies|\/join-us|^)$/.test(p);
}

/**
 * The RSS "To apply" link always routes back through We Work Remotely.
 * Some employers also include the original posting/application link in the
 * description (Notion posting, ATS, form). Prefer that direct employer link
 * when present so seekers don't have to hop through the job board; otherwise
 * fall back to the WWR listing.
 */
export function pickDirectPostingUrl(descriptionHtml: string): string | null {
  const anchors: Array<{ href: string; text: string }> = [];
  for (const match of descriptionHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    anchors.push({
      href: decodeHtmlEntities(match[1]!),
      text: plainJobText(decodeHtmlEntities(match[2] ?? "")),
    });
  }
  const candidates = anchors.map((a) => ({ ...a, url: safeHttpsUrl(a.href) ?? safeHttpsUrl(a.href.replace(/^http:\/\//i, "https://")) }))
    .filter((a): a is { href: string; text: string; url: string } => Boolean(a.url))
    .filter((a) => {
      try {
        const host = new URL(a.url).hostname;
        return !WWR_BOARD_HOST.test(host) && !NON_EMPLOYER_HOST.test(host);
      } catch {
        return false;
      }
    });

  for (const anchor of candidates) {
    if (DIRECT_APPLY_TEXT.test(anchor.text)) return anchor.url;
  }
  for (const anchor of candidates) {
    try {
      const url = new URL(anchor.url);
      if (DIRECT_ATS_HOST.test(url.hostname) && !isGenericCareersIndex(url)) return anchor.url;
    } catch {
      // ignore malformed candidate
    }
  }
  return null;
}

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
  const boardUrl = safeHttpsUrl(decodeHtmlEntities(tagText(block, "link")));
  if (!boardUrl) return null;

  const rawDescriptionHtml = decodeHtmlEntities(tagText(block, "description"));
  const { company: titleCompany, title: rawTitle } = splitWwrTitle(decodeHtmlEntities(tagText(block, "title")));
  const title = plainJobText(rawTitle).slice(0, 300);
  const description = plainJobText(rawDescriptionHtml);
  if (!title || description.length < 20) return null;
  // Prefer the employer's own posting link when the item carries one;
  // otherwise the application link stays on the WWR listing.
  const applicationUrl = pickDirectPostingUrl(rawDescriptionHtml) ?? boardUrl;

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
