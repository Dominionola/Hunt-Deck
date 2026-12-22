import { createHash } from "node:crypto";
import { plainJobText, safeHttpsUrl } from "./publicBoard";
import type { RawIngestedJob } from "./types";

/**
 * Deterministic HTML-card extraction for VC portfolio job boards whose data is
 * server-rendered (no clean JSON API): a16z (`jobs.a16z.com`) and Greylock
 * (`greylock.com/jobs/portfolio-jobs/`).
 *
 * Both are multi-company aggregators: each job card carries its own portfolio
 * company and an external apply link to that company's first-party ATS
 * (Greenhouse/Ashby/Lever/Gem/…). `careerPageAdapter`'s JSON-LD/embedded-script
 * and single-ATS strategies do not model this shape, so these two board-specific
 * extractors parse the rendered `<article>` (a16z) / `<li>` (Greylock) cards.
 */

function deterministicExternalId(platform: string, applyUrl: string): string {
  return `${platform}:${createHash("sha256").update(applyUrl).digest("hex").slice(0, 24)}`;
}

function toSafeDate(value: string): Date | undefined {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Parses a16z `<article>` job cards into `RawIngestedJob[]`. */
export function extractA16zJobCards(html: string, finalUrl: string): RawIngestedJob[] {
  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g)) {
    const block = match[1];
    const company = block.match(/href="\/company\/[^"]*"[^>]*>\s*([^<]+?)\s*<\/a>/i)?.[1]?.trim();
    const title = block.match(/<h2\b[^>]*>[\s\S]*?<a\b[^>]*>\s*([^<]+?)\s*<\/a>/i)?.[1]?.trim();
    const applyUrl = safeHttpsUrl(block.match(/href="(https:\/\/[^"]+)"/i)?.[1]);
    if (!company || !title || !applyUrl) continue;

    const timeMatch = block.match(/<time\b[^>]*dateTime="([^"]+)"/i);
    const postedAt = timeMatch?.[1] ? toSafeDate(timeMatch[1]) : undefined;

    // The location is the last non-`·` span before the <time> element.
    let location: string | undefined;
    if (timeMatch) {
      const before = block.slice(0, block.indexOf(timeMatch[0]));
      const spans = [...before.matchAll(/<span[^>]*>([^<>]+)<\/span>/g)];
      for (let i = spans.length - 1; i >= 0; i--) {
        const text = spans[i][1].trim();
        if (text && text !== "·") {
          location = text;
          break;
        }
      }
    }

    const externalJobId = deterministicExternalId("a16z", applyUrl);
    if (seen.has(externalJobId)) continue;
    seen.add(externalJobId);

    jobs.push(buildJob(title, company, location, applyUrl, postedAt, finalUrl, externalJobId));
  }
  return jobs;
}

/** Parses Greylock `<li>` job cards into `RawIngestedJob[]`. */
export function extractGreylockJobCards(html: string, finalUrl: string): RawIngestedJob[] {
  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<li\b[^>]*content-visibility[^>]*>([\s\S]*?)<\/li>/g)) {
    const block = match[1];
    const title = block.match(/href="\/jobs\/portfolio-jobs\/\?job=[^"]*"[^>]*>\s*([^<]+?)\s*<\/a>/i)?.[1]?.trim();
    const company = block.match(/<span class="captions[^"]*text-charcoal-400[^"]*">([^<]+)<\/span>/i)?.[1]?.trim();
    const location = block.match(/<span class="flex items-start gap-3">([^<]+)<\/span>/i)?.[1]?.trim();
    const applyUrl = safeHttpsUrl(block.match(/<a\b[^>]*href="(https:\/\/[^"]+)"[^>]*>/i)?.[1]);
    if (!title || !company || !applyUrl) continue;

    const externalJobId = deterministicExternalId("greylock", applyUrl);
    if (seen.has(externalJobId)) continue;
    seen.add(externalJobId);

    jobs.push(buildJob(title, company, location || undefined, applyUrl, undefined, finalUrl, externalJobId));
  }
  return jobs;
}

function buildJob(
  title: string,
  company: string,
  location: string | undefined,
  applyUrl: string,
  postedAt: Date | undefined,
  sourceUrl: string,
  externalJobId: string,
): RawIngestedJob {
  const cleanTitle = plainJobText(title).trim();
  const cleanCompany = plainJobText(company).trim();
  const remoteType: RawIngestedJob["remoteType"] = /remote/i.test(location ?? "") ? "REMOTE_ONLY" : "ANY";
  const description = [cleanTitle, location ? `Location: ${location}` : null].filter(Boolean).join(" — ");

  return {
    title: cleanTitle,
    company: cleanCompany,
    description,
    location,
    remoteType,
    atsPlatform: "OTHER",
    applicationUrl: applyUrl,
    externalJobId,
    postedAt,
    sourceUrl,
  };
}

/**
 * Dispatches to the board-specific extractor for a known VC portfolio host, or
 * returns `null` when the host is not one of the supported boards.
 */
export function extractVcPortfolioCards(hostname: string, html: string, finalUrl: string): RawIngestedJob[] | null {
  const host = hostname.toLowerCase();
  if (host === "jobs.a16z.com") return extractA16zJobCards(html, finalUrl);
  if (host === "greylock.com" || host.endsWith(".greylock.com")) return extractGreylockJobCards(html, finalUrl);
  return null;
}
