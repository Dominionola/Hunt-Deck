import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { careerPageUrlSchema } from "@/lib/validations/careerPage";
import {
  decodeHtmlEntities,
  fetchPublicHtmlSafe,
  isSafePublicHttpUrl,
} from "@/services/jobs/externalJobExtractor";
import { persistIngestedJob } from "@/services/jobs/persistJob";
import { scrapeCareerPage } from "./adapters/careerPageAdapter";
import { searchFreehireCompanies } from "./adapters/freehireAdapter";
import type { RawIngestedJob } from "./adapters/types";

export interface DiscoveredCareerCandidate {
  url: string;
  companyHint?: string;
  discoveryChannel: "web-search" | "openalex" | "freehire" | "serpapi" | "jsearch";
}

export interface CareerDiscoverySiteSummary {
  url: string;
  companyName: string;
  channel: DiscoveredCareerCandidate["discoveryChannel"];
  strategy: string;
  fetched: number;
  saved: number;
  embedded: number;
  scheduled: boolean;
}

export interface CareerDiscoveryResult {
  location: string;
  candidatesFound: number;
  probed: number;
  saved: number;
  embedded: number;
  sites: CareerDiscoverySiteSummary[];
}

export interface CareerDiscoveryDeps {
  fetcher?: typeof fetch;
  fetchHtml?: (url: string) => Promise<{ html: string; finalUrl: string }>;
  scrapePage?: typeof scrapeCareerPage;
  persist?: typeof persistIngestedJob;
  getKnownHosts?: () => Promise<Set<string>>;
  registerSchedule?: (url: string) => Promise<boolean>;
}

const AGGREGATOR_AND_SOCIAL_DOMAINS = new Set([
  "indeed.com",
  "ng.indeed.com",
  "uk.indeed.com",
  "linkedin.com",
  "www.linkedin.com",
  "glassdoor.com",
  "www.glassdoor.com",
  "jobberman.com",
  "www.jobberman.com",
  "myjobmag.com",
  "www.myjobmag.com",
  "hotnigerianjobs.com",
  "www.hotnigerianjobs.com",
  "careerjet.com.ng",
  "www.careerjet.com.ng",
  "recentcareers.com.ng",
  "naijajobportal.com.ng",
  "www.naijajobportal.com.ng",
  "recruitmentblueprint.com.ng",
  "jobzilla.ng",
  "ngcareers.com",
  "www.ngcareers.com",
  "jobgurus.com.ng",
  "www.jobgurus.com.ng",
  "jooble.org",
  "ziprecruiter.com",
  "simplyhired.com",
  "monster.com",
  "reed.co.uk",
  "totaljobs.com",
  "workable.com",
  "facebook.com",
  "www.facebook.com",
  "instagram.com",
  "www.instagram.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "www.youtube.com",
  "tiktok.com",
  "en.wikipedia.org",
  "wikipedia.org",
  "yahoo.com",
  "search.yahoo.com",
  "bing.com",
  "google.com",
]);

const LOCATION_COUNTRY_CODES: Array<[RegExp, { code: string; tldHint?: string }]> = [
  [/\b(nigeria|lagos|abuja|ibadan|port\s+harcourt|isiokpo|kano|enugu|kaduna)\b/i, { code: "ng", tldHint: ".ng" }],
  [/\b(uk|united\s+kingdom|london|manchester|birmingham|edinburgh)\b/i, { code: "gb", tldHint: ".uk" }],
  [/\b(kenya|nairobi|mombasa)\b/i, { code: "ke", tldHint: ".ke" }],
  [/\b(ghana|accra|kumasi)\b/i, { code: "gh", tldHint: ".gh" }],
  [/\b(south\s+africa|cape\s+town|johannesburg|pretoria)\b/i, { code: "za", tldHint: ".za" }],
  [/\b(canada|toronto|vancouver|montreal|ottawa)\b/i, { code: "ca", tldHint: ".ca" }],
  [/\b(germany|berlin|munich|hamburg|frankfurt)\b/i, { code: "de", tldHint: ".de" }],
  [/\b(india|bengaluru|bangalore|mumbai|delhi|hyderabad)\b/i, { code: "in", tldHint: ".in" }],
  [/\b(usa|united\s+states|new\s+york|san\s+francisco|austin|seattle|boston)\b/i, { code: "us" }],
];

export const ROTATING_DISCOVERY_LOCATIONS = [
  "Lagos, Nigeria",
  "Abuja, Nigeria",
  "Nigeria",
  "London, UK",
  "Nairobi, Kenya",
  "Remote",
] as const;

export function inferCountryFromLocation(location: string): { code: string; tldHint?: string } | null {
  for (const [pattern, info] of LOCATION_COUNTRY_CODES) {
    if (pattern.test(location)) return info;
  }
  return null;
}

export function isAggregatorOrSocialHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (AGGREGATOR_AND_SOCIAL_DOMAINS.has(host)) return true;
    const parts = host.split(".");
    for (let i = 0; i < parts.length - 1; i++) {
      const candidate = parts.slice(i).join(".");
      if (AGGREGATOR_AND_SOCIAL_DOMAINS.has(candidate)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function normalizeCandidateCareerUrl(rawUrl: string): string | null {
  // Strip Yahoo search tracking suffixes like `/RK=2/RS=...`
  const cleaned = rawUrl.replace(/\/RK=\d+\/RS=[^/?#]+$/i, "").trim();
  const parsed = careerPageUrlSchema.safeParse(cleaned);
  if (!parsed.success) return null;
  if (isAggregatorOrSocialHost(parsed.data)) return null;
  return parsed.data;
}

function parseHrefFromTag(attrs: string): string {
  const quoted = attrs.match(/\bhref\s*=\s*(["'])(.*?)\1/i);
  if (quoted?.[2]) return quoted[2].trim();
  const unquoted = attrs.match(/\bhref\s*=\s*([^\s"'<>]+)/i);
  return unquoted?.[1]?.trim() ?? "";
}

/**
 * Resolves a company homepage (e.g. `https://example.com.ng/`) into its most likely
 * careers/openings page by scanning navigation links or common career paths.
 */
export async function resolveCareerUrlFromWebsite(
  websiteUrl: string,
  fetchHtml: (url: string) => Promise<{ html: string; finalUrl: string }>
): Promise<string | null> {
  const normalizedHome = normalizeCandidateCareerUrl(
    websiteUrl.startsWith("http://") ? websiteUrl.replace(/^http:\/\//i, "https://") : websiteUrl
  );
  if (!normalizedHome) return null;

  const u = new URL(normalizedHome);
  if (/\/(careers?|jobs?|vacanc(?:y|ies)|openings?)(\.html)?\/?$/i.test(u.pathname)) {
    return normalizedHome;
  }

  try {
    const { html, finalUrl } = await fetchHtml(normalizedHome);
    const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
    for (const link of links) {
      const href = decodeHtmlEntities(parseHrefFromTag(link[1]));
      const label = link[2].replace(/<[^>]+>/g, " ").trim().toLowerCase();
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("javascript:")) {
        continue;
      }
      if (
        (/\b(careers?|jobs?|vacanc(?:y|ies)|open\s+roles?|work\s+with\s+us|join\s+us)\b/i.test(label) ||
          /\/(careers?|jobs?|vacanc(?:y|ies)|openings?)(\.html)?\/?$/i.test(href)) &&
        !/\b(scholarship|admissions?|tuition|student|login|news|blog)\b/i.test(`${href} ${label}`)
      ) {
        try {
          const resolved = new URL(href, finalUrl).toString();
          const safe = normalizeCandidateCareerUrl(resolved);
          if (safe) return safe;
        } catch {
          // Ignore malformed href
        }
      }
    }
  } catch {
    // Homepage unavailable or non-HTML
  }

  // Fallback: probe standard `/careers` path on the same origin
  const defaultCareersUrl = new URL("/careers", u.origin).toString();
  try {
    const { finalUrl } = await fetchHtml(defaultCareersUrl);
    return normalizeCandidateCareerUrl(finalUrl);
  } catch {
    return null;
  }
}

async function discoverFromWebSearch(
  location: string,
  fetcher: typeof fetch
): Promise<DiscoveredCareerCandidate[]> {
  const country = inferCountryFromLocation(location);
  const queries = [
    country?.tldHint
      ? `site:${country.tldHint} careers apply`
      : `careers openings ${location}`,
    `careers vacancies apply ${location}`,
  ];

  const found = new Map<string, DiscoveredCareerCandidate>();

  for (const query of queries) {
    try {
      const url = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}`;
      const res = await fetcher(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) continue;
      const html = (await res.text()).slice(0, 500_000);
      const matches = [...html.matchAll(/RU=(https?[^/]+(?:\/[^&\s"'<>]*)?)/gi)];
      for (const match of matches) {
        let decoded = "";
        try {
          decoded = decodeURIComponent(match[1]);
        } catch {
          continue;
        }
        const safeUrl = normalizeCandidateCareerUrl(decoded);
        if (!safeUrl) continue;
        const parsed = new URL(safeUrl);
        if (
          !/career|job|vacan|hiring|apply|recruit|talent|openings/i.test(
            `${parsed.hostname}${parsed.pathname}`
          )
        ) {
          continue;
        }
        if (!found.has(parsed.origin)) {
          found.set(parsed.origin, { url: safeUrl, discoveryChannel: "web-search" });
        }
      }
    } catch {
      // Non-fatal: continue with remaining discovery channels
    }
  }

  return [...found.values()];
}

async function discoverFromSerpApi(
  location: string,
  fetcher: typeof fetch
): Promise<DiscoveredCareerCandidate[]> {
  const apiKey = process.env.SERPAPI_KEY?.trim();
  if (!apiKey) return [];
  const country = inferCountryFromLocation(location);
  const query = country?.tldHint
    ? `site:${country.tldHint} (inurl:careers OR inurl:jobs OR inurl:vacancies) "${location}"`
    : `(inurl:careers OR inurl:jobs) "open positions" "${location}"`;

  try {
    const res = await fetcher(
      `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(query)}&num=10&api_key=${encodeURIComponent(apiKey)}`,
      { redirect: "error", signal: AbortSignal.timeout(10_000) }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      organic_results?: Array<{ link?: string; title?: string }>;
    };
    const out: DiscoveredCareerCandidate[] = [];
    for (const item of data.organic_results ?? []) {
      const safe = item.link ? normalizeCandidateCareerUrl(item.link) : null;
      if (safe) {
        out.push({
          url: safe,
          companyHint: item.title?.split(/[|\-–—]/)[0]?.trim(),
          discoveryChannel: "serpapi",
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function discoverFromOpenAlex(
  location: string,
  fetcher: typeof fetch
): Promise<DiscoveredCareerCandidate[]> {
  const country = inferCountryFromLocation(location);
  const filter = country
    ? `country_code:${country.code}`
    : `default.search:${encodeURIComponent(location)}`;
  try {
    const res = await fetcher(
      `https://api.openalex.org/institutions?filter=${filter}&per-page=10&sort=works_count:desc`,
      {
        headers: { Accept: "application/json", "User-Agent": "HuntDeckBot/1.0" },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{ display_name?: string; homepage_url?: string | null }>;
    };
    const out: DiscoveredCareerCandidate[] = [];
    for (const inst of json.results ?? []) {
      if (!inst.homepage_url) continue;
      const httpsHome = inst.homepage_url.replace(/^http:\/\//i, "https://");
      if (!isSafePublicHttpUrl(httpsHome)) continue;
      out.push({
        url: httpsHome,
        companyHint: inst.display_name,
        discoveryChannel: "openalex",
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function discoverFromFreehireCompanies(
  location: string,
  fetcher: typeof fetch
): Promise<DiscoveredCareerCandidate[]> {
  try {
    const companies = await searchFreehireCompanies(location, 10, fetcher);
    const out: DiscoveredCareerCandidate[] = [];
    for (const c of companies) {
      if (!c.website) continue;
      const httpsSite = c.website.replace(/^http:\/\//i, "https://");
      const safe = normalizeCandidateCareerUrl(httpsSite);
      if (safe) {
        out.push({
          url: safe,
          companyHint: c.name,
          discoveryChannel: "freehire",
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function defaultKnownHosts(): Promise<Set<string>> {
  const hosts = new Set<string>();
  try {
    const scheduled = await db.$queryRaw<Array<{ board: string }>>`
      SELECT board FROM job_source_schedules WHERE platform::text = 'OTHER' LIMIT 200
    `;
    for (const row of scheduled) {
      try {
        hosts.add(new URL(row.board).hostname.replace(/^www\./, "").toLowerCase());
      } catch {
        // Ignore non-URL boards
      }
    }

    const recent = await db.jobPosting.findMany({
      where: { atsPlatform: "OTHER" },
      select: { applicationUrl: true },
      orderBy: { postedAt: "desc" },
      take: 250,
    });
    for (const row of recent) {
      try {
        hosts.add(new URL(row.applicationUrl).hostname.replace(/^www\./, "").toLowerCase());
      } catch {
        // Ignore invalid URL
      }
    }
  } catch {
    // Non-fatal when DB unavailable
  }
  return hosts;
}

async function defaultAutoRegisterCareerSchedule(url: string): Promise<boolean> {
  if (process.env.JOB_SOURCE_SCHEDULER_ENABLED !== "1") return false;
  try {
    const parsedUrl = careerPageUrlSchema.safeParse(url);
    if (!parsedUrl.success) return false;
    const admin = await db.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    if (!admin) return false;

    const countRows = await db.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM job_source_schedules WHERE platform::text = 'OTHER' AND enabled = true
    `;
    const existing = await db.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM job_source_schedules WHERE platform::text = 'OTHER' AND board = ${parsedUrl.data}
    `;
    if ((countRows[0]?.count ?? 0) >= 50 && existing.length === 0) return false;

    const id = createHash("sha256")
      .update(`other-schedule:${parsedUrl.data}`)
      .digest("hex")
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-4$3-8$4-$5");

    const nextRun = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db.$executeRaw`
      INSERT INTO job_source_schedules (id, platform, board, "approvedBy", enabled, "nextRunAt", "intervalHours", "reviewedAt")
      VALUES (${id}, 'OTHER'::"AtsPlatform", ${parsedUrl.data}, ${admin.id}, true, ${nextRun}, 24, NOW())
      ON CONFLICT (platform, board) DO UPDATE SET
        enabled = true,
        "reviewedAt" = NOW()
    `;
    return true;
  } catch {
    return false;
  }
}

/**
 * Discovers brand-new employer & university career pages across the web by location,
 * scrapes live openings safely via `scrapeCareerPage`, persists jobs to PostgreSQL,
 * and registers active career portals for recurring 24h updates.
 */
export async function discoverAndScrapeCareerPages(
  input: {
    location?: string;
    maxSites?: number;
    maxJobsPerSite?: number;
    autoSchedule?: boolean;
  },
  deps: CareerDiscoveryDeps = {}
): Promise<CareerDiscoveryResult> {
  const location = (input.location || "Nigeria").trim().slice(0, 80);
  const maxSites = Math.min(8, Math.max(1, input.maxSites ?? 4));
  const maxJobsPerSite = Math.min(25, Math.max(1, input.maxJobsPerSite ?? 15));
  const fetcher = deps.fetcher ?? fetch;
  const fetchHtml =
    deps.fetchHtml ??
    ((targetUrl: string) =>
      fetchPublicHtmlSafe(targetUrl, {
        requireHttps: true,
        timeoutMs: 10_000,
        maxBytes: 1_500_000,
      }));
  const scrapePage = deps.scrapePage ?? scrapeCareerPage;
  const persist = deps.persist ?? persistIngestedJob;
  const knownHosts = await (deps.getKnownHosts ?? defaultKnownHosts)();
  const registerSchedule = deps.registerSchedule ?? defaultAutoRegisterCareerSchedule;

  const settled = await Promise.allSettled([
    discoverFromSerpApi(location, fetcher),
    discoverFromWebSearch(location, fetcher),
    discoverFromFreehireCompanies(location, fetcher),
    discoverFromOpenAlex(location, fetcher),
  ]);

  const rawCandidates = settled.flatMap((res) => (res.status === "fulfilled" ? res.value : []));
  const dedupedByHost = new Map<string, DiscoveredCareerCandidate>();

  for (const candidate of rawCandidates) {
    try {
      const host = new URL(candidate.url).hostname.replace(/^www\./, "").toLowerCase();
      if (knownHosts.has(host)) continue; // Focus on brand-new employers not yet in DB
      if (!dedupedByHost.has(host)) {
        dedupedByHost.set(host, candidate);
      }
    } catch {
      // Ignore malformed candidate
    }
  }

  const CHANNEL_PRIORITY: Record<DiscoveredCareerCandidate["discoveryChannel"], number> = {
    serpapi: 0,
    "web-search": 1,
    jsearch: 2,
    freehire: 3,
    openalex: 4,
  };
  const orderedCandidates = [...dedupedByHost.values()]
    .sort((a, b) => CHANNEL_PRIORITY[a.discoveryChannel] - CHANNEL_PRIORITY[b.discoveryChannel])
    .slice(0, maxSites * 4);
  const sites: CareerDiscoverySiteSummary[] = [];
  let savedTotal = 0;
  let embeddedTotal = 0;
  let probed = 0;
  let sitesWithJobs = 0;

  for (const candidate of orderedCandidates) {
    if (sitesWithJobs >= maxSites || probed >= maxSites * 3) break;

    let careerUrl = candidate.url;
    try {
      const path = new URL(candidate.url).pathname;
      if (!/\/(careers?|jobs?|vacanc(?:y|ies)|openings?|apply)/i.test(path)) {
        const resolved = await resolveCareerUrlFromWebsite(candidate.url, fetchHtml);
        if (!resolved) continue;
        careerUrl = resolved;
      }
    } catch {
      continue;
    }

    probed++;
    try {
      const scrape = await scrapePage({
        url: careerUrl,
        companyName: candidate.companyHint,
        defaultLocation: location,
        maxJobs: maxJobsPerSite,
        followDetailPages: true,
      });

      let saved = 0;
      let embedded = 0;
      for (const job of scrape.jobs) {
        const enrichedJob: RawIngestedJob = {
          ...job,
          location: job.location || location,
        };
        try {
          const persisted = await persist(enrichedJob);
          saved++;
          savedTotal++;
          if (persisted.embedded) {
            embedded++;
            embeddedTotal++;
          }
        } catch {
          // Continue persisting remaining postings
        }
      }

      const scheduled =
        saved > 0 && input.autoSchedule !== false ? await registerSchedule(careerUrl) : false;

      if (saved > 0) sitesWithJobs++;
      sites.push({
        url: careerUrl,
        companyName: scrape.companyName,
        channel: candidate.discoveryChannel,
        strategy: scrape.strategy,
        fetched: scrape.fetched,
        saved,
        embedded,
        scheduled,
      });
    } catch {
      // Site failed or yielded no scrapeable HTML; move cleanly to next candidate
    }
  }

  return {
    location,
    candidatesFound: dedupedByHost.size,
    probed,
    saved: savedTotal,
    embedded: embeddedTotal,
    sites,
  };
}
