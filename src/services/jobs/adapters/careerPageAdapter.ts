import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import {
  aiExtractedCareerPageSchema,
  careerPageIngestionRequestSchema,
  type AiExtractedCareerPage,
} from "@/lib/validations/careerPage";
import type { IngestionSource } from "@/lib/validations/jobIngestion";
import { callStructuredJsonWithFailover } from "@/services/ai/geminiWriter";
import { resolveDisplayCompanyName } from "@/services/contacts/contactIntelligenceService";
import {
  assertSafePublicUrl,
  decodeHtmlEntities,
  extractJobFromHtml,
  extractLocationFromJsonLd,
  extractMetaContent,
  fetchPublicHtmlSafe,
  findAllJobPostingJsonLd,
  inferCompanyFromUrl,
  inferRemoteType,
  isSafePublicHttpUrl,
  stripHtmlToText,
} from "@/services/jobs/externalJobExtractor";
import { BoardRequestError, fetchPublicBoard } from "./publicBoard";
import { extractVcPortfolioCards } from "./vcPortfolioCards";
import { CARBON_CAREERS_HOSTS, fetchCarbonJobs } from "./carbonAdapter";
import { extractZohoPostingJobs } from "./zohoAdapter";
import { fetchWpJobs } from "./wpAdapter";
import type { RawIngestedJob } from "./types";

export interface CuratedCareerPage {
  id: string;
  companyName: string;
  url: string;
  region: string;
  focus: string;
  defaultLocation: string;
}

export const CURATED_CAREER_PAGES: readonly CuratedCareerPage[] = [
  {
    id: "walkreach-ng",
    companyName: "Walk Reach Solutions",
    url: "https://walkreach.com.ng/careers.html",
    region: "Nigeria & Global Remote",
    focus: "Engineering, Business Consulting, Marketing & Operations (Abuja + Global Remote)",
    defaultLocation: "Abuja, Nigeria (Remote)",
  },
  {
    id: "wigwe-university-ng",
    companyName: "Wigwe University",
    url: "https://www.wigweuniversity.edu.ng/careers/",
    region: "Nigeria (Rivers State)",
    focus: "Academic Faculty, Engineering, Computing, Administration & Campus Operations",
    defaultLocation: "Isiokpo, Rivers State, Nigeria",
  },
  {
    id: "a16z-portfolio",
    companyName: "a16z Portfolio Companies",
    url: "https://jobs.a16z.com/jobs",
    region: "Global (portfolio companies)",
    focus: "All roles across a16z-backed startups (multi-company aggregator)",
    defaultLocation: "",
  },
  {
    id: "greylock-portfolio",
    companyName: "Greylock Portfolio Companies",
    url: "https://greylock.com/jobs/portfolio-jobs/",
    region: "Global (portfolio companies)",
    focus: "All roles across the Greylock portfolio (multi-company aggregator)",
    defaultLocation: "",
  },
  // Canonical board/search URLs reverse-engineered 2026-12-25/26 (REA tier):
  // scrape these directly — the companies' marketing /careers pages route
  // here through JS apps the generic strategies cannot read.
  {
    id: "carbon-careers-api",
    companyName: "Carbon",
    url: "https://careers.getcarbon.co/careers",
    region: "Nigeria",
    focus: "Carbon Microfinance Bank roles via its public recruitment API",
    defaultLocation: "Lagos, Nigeria",
  },
  {
    id: "workpay-manatal",
    companyName: "Workpay",
    url: "https://workpay-2.careers-page.com/",
    region: "Global (Manatal board)",
    focus: "Workpay product, payroll and business roles",
    defaultLocation: "Remote",
  },
  {
    id: "max-manatal",
    companyName: "MAX (Metro Africa Xpress)",
    url: "https://maxdrive.careers-page.com/",
    region: "Nigeria, Ghana",
    focus: "MAX fleet, field operations and hub roles across Nigeria",
    defaultLocation: "Lagos, Nigeria",
  },
  {
    id: "nomba-zoho",
    companyName: "Nomba",
    url: "https://nomba.zohorecruit.com/jobs/Careers",
    region: "Nigeria",
    focus: "Nomba (Nombank MFB) roles via Zoho Recruit career site",
    defaultLocation: "Lagos, Nigeria",
  },
  {
    id: "discovery-rmk-search",
    companyName: "Discovery Limited",
    url: "https://careers.discovery.co.za/search/?createNewAlert=false&q=&locationsearch=",
    region: "South Africa",
    focus: "Discovery Group roles via SuccessFactors RMK search",
    defaultLocation: "Sandton, Gauteng, South Africa",
  },
  {
    id: "nedbank-rmk-search",
    companyName: "Nedbank",
    url: "https://jobs.nedbank.co.za/search/?createNewAlert=false&q=&locationsearch=",
    region: "South Africa",
    focus: "Nedbank Group roles via SuccessFactors RMK search",
    defaultLocation: "Johannesburg, Gauteng, South Africa",
  },
  {
    id: "capitec-rmk-search",
    companyName: "Capitec Bank",
    url: "https://careers.capitecbank.co.za/search/",
    region: "South Africa",
    focus: "Capitec Bank roles via SuccessFactors RMK search",
    defaultLocation: "Stellenbosch, Western Cape, South Africa",
  },
  {
    id: "alpaca-greenhouse",
    companyName: "Alpaca",
    url: "https://alpaca.markets/hiring",
    region: "Global (Remote)",
    focus: "Alpaca brokerage/API roles via its Greenhouse board (found via We Work Remotely)",
    defaultLocation: "Remote",
  },
];

export type CareerPageExtractionStrategy =
  | "json-ld"
  | "embedded-script"
  | "portfolio-cards"
  | "carbon-api"
  | "zoho-embedded"
  | "wp-rest"
  | "detail-links"
  | "ats-board"
  | "ai-structured";

export interface CareerPageScrapeResult {
  sourceUrl: string;
  finalUrl: string;
  companyName: string;
  strategy: CareerPageExtractionStrategy;
  fetched: number;
  selected: number;
  invalid: number;
  jobs: RawIngestedJob[];
}

export interface CareerPageAdapterDeps {
  fetchHtml?: (url: string) => Promise<{ html: string; finalUrl: string }>;
  fetchBoard?: typeof fetchPublicBoard;
  extractWithAi?: (params: {
    pageText: string;
    sourceUrl: string;
    companyHint: string;
  }) => Promise<AiExtractedCareerPage | null>;
}

const JOB_DETAIL_PATH_RE =
  /\/(?:careers\/job|jobs?|vacanc(?:y|ies)|openings?|positions?|roles?|apply)\b/i;
const IGNORED_PATH_RE =
  /\/(?:about|contact|news|blog|events|admissions|privacy|terms|cookie|login|signin|sign-in|wp-content|wp-json|feed|category|tag)\b|\.(?:png|jpe?g|gif|svg|webp|css|js|ico|woff2?|pdf|zip)$/i;
const DETAIL_CONCURRENCY = 3;
const MAX_DETAIL_PAGES = 15;

function deterministicExternalId(sourceUrl: string, identity: string): string {
  const hash = createHash("sha256")
    .update(`${sourceUrl.toLowerCase()}::${identity.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 24);
  return `career:${hash}`;
}

function slugifyRole(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "role"
  );
}

function resolveSafeHttpsUrl(candidate: string | undefined, baseUrl: string): string | null {
  if (!candidate) return null;
  const cleaned = decodeHtmlEntities(candidate.trim());
  if (!cleaned || cleaned.startsWith("mailto:") || cleaned.startsWith("tel:") || cleaned.startsWith("javascript:")) {
    return null;
  }
  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol !== "https:") return null;
    if (!isSafePublicHttpUrl(resolved.toString())) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function inferPageCompanyName(html: string, finalUrl: string, override?: string): string {
  if (override?.trim()) return override.trim().slice(0, 140);
  const siteName = extractMetaContent(html, "og:site_name");
  if (siteName && siteName.length >= 2) {
    return resolveDisplayCompanyName(siteName, "").slice(0, 140) || inferCompanyFromUrl(finalUrl);
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleRaw = titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : "";
  const segments = titleRaw
    .split(/\s*[|\-–—]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const atMatch = segment.match(/^(?:careers?|jobs?|open\s+roles?|join)\s+(?:at|with|@)\s+(.+)$/i);
    if (atMatch?.[1] && atMatch[1].trim().length >= 2) {
      return resolveDisplayCompanyName(atMatch[1].trim(), "").slice(0, 140);
    }
  }

  const shortNonCareerSegment = segments.find(
    (s) => s.length >= 2 && s.length <= 48 && !/^(careers?|jobs?|home|apply|openings?)$/i.test(s)
  );
  const lastSegment = segments[segments.length - 1];
  const fallbackSegment =
    lastSegment && lastSegment.length <= 40 && !/^(careers?|jobs?|apply)$/i.test(lastSegment)
      ? lastSegment
      : shortNonCareerSegment;

  const candidate = fallbackSegment || inferCompanyFromUrl(finalUrl);
  return resolveDisplayCompanyName(candidate, "").slice(0, 140) || inferCompanyFromUrl(finalUrl);
}

function inferDefaultLocationFromPage(html: string, finalUrl: string, override?: string): string | undefined {
  if (override?.trim()) return override.trim().slice(0, 120);
  try {
    const host = new URL(finalUrl).hostname.toLowerCase();
    if (host.endsWith(".ng") || host.endsWith(".edu.ng") || host.endsWith(".com.ng")) {
      if (/\bisiokpo\b|\bport\s+harcourt\b|\brivers\s+state\b/i.test(html)) {
        return "Isiokpo, Rivers State, Nigeria";
      }
      if (/\babuja\b/i.test(html)) {
        return "Abuja, Nigeria";
      }
      if (/\blagos\b/i.test(html)) {
        return "Lagos, Nigeria";
      }
      return "Nigeria";
    }
  } catch {
    // Ignore invalid URL
  }
  return undefined;
}

function cleanJobTitle(raw: string, companyName?: string): string {
  let cleaned = decodeHtmlEntities(stripHtmlToText(raw))
    .replace(/\s*\|\s*[^|]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (companyName) {
    const escapedCompany = companyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`\\s*[-–—|]\\s*${escapedCompany}$`, "i"), "").trim();
  }
  return cleaned.slice(0, 180);
}

function buildRoleDescription(params: {
  summary?: string;
  department?: string;
  employmentType?: string;
  experience?: string;
  responsibilities?: string[];
  requirements?: string[];
}): string {
  const parts: string[] = [];
  const meta: string[] = [];
  if (params.department) meta.push(`Department: ${params.department}`);
  if (params.employmentType) meta.push(`Type: ${params.employmentType}`);
  if (params.experience) meta.push(`Experience: ${params.experience}`);
  if (meta.length > 0) parts.push(meta.join(" · "));
  if (params.summary) parts.push(params.summary.trim());
  if (params.responsibilities && params.responsibilities.length > 0) {
    parts.push(`Responsibilities:\n- ${params.responsibilities.join("\n- ")}`);
  }
  if (params.requirements && params.requirements.length > 0) {
    parts.push(`Requirements:\n- ${params.requirements.join("\n- ")}`);
  }
  return parts.join("\n\n").trim().slice(0, 12000);
}

/** Extracts `JobPosting` JSON-LD items embedded on a career page. */
function extractJsonLdJobs(
  html: string,
  finalUrl: string,
  companyFallback: string,
  locationFallback?: string
): RawIngestedJob[] {
  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();
  const ldMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];

  for (const match of ldMatches) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(match[1].trim());
    } catch {
      continue;
    }

    for (const item of findAllJobPostingJsonLd(parsed)) {
      const title = typeof item.title === "string" ? cleanJobTitle(item.title) : "";
      const rawDesc = typeof item.description === "string" ? stripHtmlToText(item.description) : "";
      if (!title || rawDesc.length < 30) continue;

      const org = item.hiringOrganization as Record<string, unknown> | undefined;
      const company = resolveDisplayCompanyName(
        (org && typeof org.name === "string" ? decodeHtmlEntities(org.name.trim()) : "") || companyFallback,
        rawDesc
      );
      const location = extractLocationFromJsonLd(item.jobLocation) || locationFallback;
      const isTelecommute =
        typeof item.jobLocationType === "string" &&
        item.jobLocationType.toUpperCase() === "TELECOMMUTE";
      const remoteType = isTelecommute
        ? "REMOTE_ONLY"
        : inferRemoteType(`${title} ${location ?? ""} ${rawDesc}`);

      const itemUrl =
        resolveSafeHttpsUrl(typeof item.url === "string" ? item.url : undefined, finalUrl) ??
        `${finalUrl}#${slugifyRole(title)}`;

      const key = `${title.toLowerCase()}::${itemUrl}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const identifier =
        typeof item.identifier === "string"
          ? item.identifier
          : item.identifier && typeof item.identifier === "object"
            ? String((item.identifier as Record<string, unknown>).value ?? "")
            : "";

      const postedAtRaw = typeof item.datePosted === "string" ? new Date(item.datePosted) : null;
      const postedAt = postedAtRaw && Number.isFinite(postedAtRaw.getTime()) ? postedAtRaw : undefined;

      jobs.push({
        title,
        company,
        description: rawDesc.slice(0, 12000),
        location,
        remoteType,
        atsPlatform: "OTHER",
        applicationUrl: itemUrl,
        externalJobId: deterministicExternalId(finalUrl, identifier || `${title}:${itemUrl}`),
        postedAt,
        sourceUrl: finalUrl,
      });
    }
  }

  return jobs;
}

/**
 * Safely tokenizes a JS object-literal array slice into valid JSON without `eval`.
 * Rejects non-literal scripts silently by failing `JSON.parse`.
 */
export function safeParseJsObjectArray(rawSlice: string): unknown[] | null {
  const input = rawSlice.trim();
  if (!input.startsWith("[") || !input.endsWith("]")) return null;

  let out = "";
  let i = 0;
  let state: "code" | "dq" | "sq" | "bt" = "code";

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1] ?? "";

    if (state === "code") {
      if (ch === "/" && next === "/") {
        i += 2;
        while (i < input.length && input[i] !== "\n") i++;
        continue;
      }
      if (ch === "/" && next === "*") {
        i += 2;
        while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i++;
        i += 2;
        continue;
      }
      if (ch === '"') {
        state = "dq";
        out += ch;
        i++;
        continue;
      }
      if (ch === "'" || ch === "`") {
        state = ch === "'" ? "sq" : "bt";
        out += '"';
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (ch === "\\") {
      if (next === "'") {
        out += "'";
        i += 2;
        continue;
      }
      if (next === '"' && state === "dq") {
        out += '\\"';
        i += 2;
        continue;
      }
      if (next === "`" && state === "bt") {
        out += "`";
        i += 2;
        continue;
      }
      out += ch + next;
      i += 2;
      continue;
    }

    if (state === "dq") {
      out += ch;
      if (ch === '"') state = "code";
      i++;
      continue;
    }

    if ((state === "sq" && ch === "'") || (state === "bt" && ch === "`")) {
      out += '"';
      state = "code";
      i++;
      continue;
    }

    if (ch === '"') {
      out += '\\"';
    } else if (ch === "\n") {
      out += "\\n";
    } else if (ch === "\r") {
      // Skip raw carriage return inside JS literal strings
    } else if (ch === "\t") {
      out += "\\t";
    } else {
      out += ch;
    }
    i++;
  }

  // Quote unquoted object keys outside string literals and strip trailing commas
  let normalized = "";
  let inString = false;
  let escapeNext = false;
  for (let idx = 0; idx < out.length; idx++) {
    const ch = out[idx];
    if (inString) {
      normalized += ch;
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === "\\") {
        escapeNext = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      normalized += ch;
      continue;
    }
    if ((ch === "{" || ch === ",") && idx + 1 < out.length) {
      normalized += ch;
      const rest = out.slice(idx + 1);
      const keyMatch = rest.match(/^(\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/);
      if (keyMatch) {
        normalized += `${keyMatch[1]}"${keyMatch[2]}"${keyMatch[3]}`;
        idx += keyMatch[0].length;
      }
      continue;
    }
    normalized += ch;
  }

  const withoutTrailingCommas = normalized.replace(/,(\s*[}\]])/g, "$1");
  try {
    const parsed = JSON.parse(withoutTrailingCommas);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractBalancedArrayAt(scriptBody: string, openBracketIndex: number): string | null {
  let depth = 0;
  let quote: '"' | "'" | "`" | null = null;
  let lineComment = false;
  let blockComment = false;

  for (let i = openBracketIndex; i < scriptBody.length && i - openBracketIndex < 250_000; i++) {
    const ch = scriptBody[i];
    const next = scriptBody[i + 1] ?? "";

    if (lineComment) {
      if (ch === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") {
        blockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "/") {
      lineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        return scriptBody.slice(openBracketIndex, i + 1);
      }
    }
  }
  return null;
}

function mapStructuredObjectsToJobs(
  items: unknown[],
  finalUrl: string,
  companyFallback: string,
  locationFallback?: string
): RawIngestedJob[] {
  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const rec = rawItem as Record<string, unknown>;
    const rawTitle = rec.title ?? rec.role ?? rec.position ?? rec.name;
    if (typeof rawTitle !== "string" || rawTitle.trim().length < 2) continue;

    const title = cleanJobTitle(rawTitle);
    const department = typeof rec.department === "string" ? rec.department.trim() : undefined;
    const employmentType = typeof rec.type === "string" ? rec.type.trim() : undefined;
    const experience = typeof rec.experience === "string" ? rec.experience.trim() : undefined;
    const summaryRaw =
      typeof rec.summary === "string"
        ? rec.summary
        : typeof rec.description === "string"
          ? stripHtmlToText(rec.description)
          : typeof rec.overview === "string"
            ? rec.overview
            : "";
    const responsibilities = Array.isArray(rec.responsibilities)
      ? rec.responsibilities.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    const requirements = Array.isArray(rec.requirements)
      ? rec.requirements.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];

    const description = buildRoleDescription({
      summary: summaryRaw,
      department,
      employmentType,
      experience,
      responsibilities,
      requirements,
    });
    if (description.length < 30) continue;

    const locCandidate =
      (typeof rec.locationLabel === "string" && rec.locationLabel.trim()) ||
      (typeof rec.location === "string" && rec.location.trim()) ||
      locationFallback;
    const location =
      locCandidate && locationFallback && !locCandidate.toLowerCase().includes(locationFallback.toLowerCase())
        ? /global|world|remote/i.test(locCandidate) && locationFallback.toLowerCase().includes("nigeria")
          ? `${locCandidate} · ${locationFallback}`
          : locCandidate
        : locCandidate;

    const remoteType = inferRemoteType(
      `${title} ${locCandidate ?? ""} ${employmentType ?? ""} ${description}`
    );

    const idSlug =
      (typeof rec.id === "string" && rec.id.trim()) ||
      (typeof rec.slug === "string" && rec.slug.trim()) ||
      slugifyRole(title);

    const directUrl =
      resolveSafeHttpsUrl(
        typeof rec.applyUrl === "string"
          ? rec.applyUrl
          : typeof rec.url === "string"
            ? rec.url
            : typeof rec.applicationUrl === "string"
              ? rec.applicationUrl
              : undefined,
        finalUrl
      ) ?? `${finalUrl}#${slugifyRole(idSlug)}`;

    const dedupeKey = `${title.toLowerCase()}::${directUrl}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    jobs.push({
      title,
      company: companyFallback,
      description,
      location: location?.slice(0, 160),
      remoteType,
      atsPlatform: "OTHER",
      applicationUrl: directUrl,
      externalJobId: deterministicExternalId(finalUrl, idSlug),
      sourceUrl: finalUrl,
    });
  }

  return jobs;
}

/** Extracts inline JS role arrays (e.g. `const ROLES_DATA = [...]`) or `<script type="application/json">` jobs. */
function extractEmbeddedScriptJobs(
  html: string,
  finalUrl: string,
  companyFallback: string,
  locationFallback?: string
): RawIngestedJob[] {
  const scriptMatches = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const collected: RawIngestedJob[] = [];

  for (const match of scriptMatches) {
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    if (/\bsrc\s*=/i.test(attrs) || !body.trim()) continue;
    if (/application\/ld\+json/i.test(attrs)) continue;

    if (/application\/json/i.test(attrs)) {
      try {
        const parsed = JSON.parse(body.trim()) as unknown;
        const candidateArrays = findCandidateArrays(parsed);
        for (const arr of candidateArrays) {
          collected.push(
            ...mapStructuredObjectsToJobs(arr, finalUrl, companyFallback, locationFallback)
          );
        }
      } catch {
        // Ignore non-JSON script blocks
      }
      continue;
    }

    if (!/\b(title|role|position)\b/i.test(body) || !/\[/.test(body)) continue;

    const assignMatches = [
      ...body.matchAll(/(?:ROLES_DATA|JOBS_DATA|OPEN_ROLES|CAREERS_DATA|roles|jobs|positions)\s*(?:=|:)\s*(\[)/gi),
    ];

    for (const assign of assignMatches) {
      const idx = assign.index !== undefined ? assign.index + assign[0].length - 1 : -1;
      if (idx < 0) continue;
      const slice = extractBalancedArrayAt(body, idx);
      if (!slice) continue;
      const parsedArray = safeParseJsObjectArray(slice);
      if (parsedArray && parsedArray.length > 0) {
        collected.push(
          ...mapStructuredObjectsToJobs(parsedArray, finalUrl, companyFallback, locationFallback)
        );
      }
    }
  }

  return collected;
}

function findCandidateArrays(node: unknown, depth = 0): unknown[][] {
  if (depth > 5 || !node || typeof node !== "object") return [];
  if (Array.isArray(node)) {
    const looksLikeJobs =
      node.length > 0 &&
      typeof node[0] === "object" &&
      node[0] !== null &&
      ("title" in node[0] || "role" in node[0] || "position" in node[0]);
    if (looksLikeJobs) return [node];
    return node.flatMap((child) => findCandidateArrays(child, depth + 1));
  }
  return Object.values(node as Record<string, unknown>).flatMap((val) =>
    findCandidateArrays(val, depth + 1)
  );
}

/** Detects linked public ATS boards inside HTML (href/iframe/script). */
function detectLinkedAtsSource(html: string): IngestionSource | null {
  const patterns: Array<{ platform: IngestionSource["platform"]; re: RegExp }> = [
    { platform: "GREENHOUSE", re: /https?:\/\/(?:job-boards|boards)\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]{2,64})/i },
    { platform: "LEVER", re: /https?:\/\/jobs\.lever\.co\/([a-z0-9_-]{2,64})/i },
    { platform: "ASHBY", re: /https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_-]{2,64})/i },
    { platform: "WORKABLE", re: /https?:\/\/apply\.workable\.com\/([a-z0-9_-]{2,64})/i },
    { platform: "SMARTRECRUITERS", re: /https?:\/\/jobs\.smartrecruiters\.com\/([a-z0-9_-]{2,64})/i },
    { platform: "RECRUITEE", re: /https?:\/\/([a-z0-9_-]{2,64})\.recruitee\.com/i },
  ];

  for (const { platform, re } of patterns) {
    const match = html.match(re);
    if (match?.[1]) {
      return { platform, board: match[1].toLowerCase() };
    }
  }
  return null;
}

interface DiscoveredDetailCandidate {
  detailUrl: string;
  applyUrl?: string;
  cardTitle?: string;
  cardExcerpt?: string;
  cardLocation?: string;
}

function parseAnchorHref(attrs: string): string {
  const quoted = attrs.match(/\bhref\s*=\s*(["'])(.*?)\1/i);
  if (quoted?.[2]) return quoted[2].trim();
  const unquoted = attrs.match(/\bhref\s*=\s*([^\s"'<>]+)/i);
  return unquoted?.[1]?.trim() ?? "";
}

/** Finds candidate job detail links & card metadata on a career index HTML page. */
export function discoverJobDetailCandidates(
  html: string,
  baseUrl: string
): DiscoveredDetailCandidate[] {
  const base = new URL(baseUrl);
  const candidates = new Map<string, DiscoveredDetailCandidate>();

  // 1. Inspect <article> cards (WordPress/CMS job grids like Wigwe University)
  const articleMatches = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)];
  for (const article of articleMatches) {
    const block = article[1];
    const links = [...block.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
    let detailUrl: string | null = null;
    let applyUrl: string | undefined;
    let titleFromHeading = "";

    const headingMatch = block.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
    if (headingMatch) {
      titleFromHeading = cleanJobTitle(headingMatch[1]);
    }

    for (const link of links) {
      const href = parseAnchorHref(link[1]);
      const resolved = resolveSafeHttpsUrl(href, baseUrl);
      if (!resolved) continue;
      const u = new URL(resolved);
      if (u.origin !== base.origin) continue;
      const label = stripHtmlToText(link[2]).toLowerCase();
      if (/apply/i.test(resolved) || /\bapply\b/.test(label)) {
        applyUrl = applyUrl ?? resolved;
      } else if (
        resolved !== base.toString() &&
        !IGNORED_PATH_RE.test(u.pathname) &&
        JOB_DETAIL_PATH_RE.test(u.pathname)
      ) {
        detailUrl = detailUrl ?? resolved;
      }
    }

    const chosenUrl = detailUrl ?? applyUrl;
    if (!chosenUrl) continue;

    const excerptMatch = block.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
    const cardExcerpt = excerptMatch ? stripHtmlToText(excerptMatch[1]) : stripHtmlToText(block);
    const metaLocationMatch = block.match(/⌖\s*([^<\n]+)|location[:\s]+([^<\n]+)/i);
    const cardLocation = metaLocationMatch
      ? stripHtmlToText(metaLocationMatch[1] ?? metaLocationMatch[2] ?? "")
      : undefined;

    candidates.set(chosenUrl, {
      detailUrl: chosenUrl,
      applyUrl: applyUrl ?? chosenUrl,
      cardTitle: titleFromHeading || undefined,
      cardExcerpt: cardExcerpt.slice(0, 600),
      cardLocation: cardLocation?.slice(0, 120),
    });
  }

  // 2. Scan standalone <a> links outside cards that clearly target individual job pages
  const knownUrls = new Set<string>();
  for (const c of candidates.values()) {
    knownUrls.add(c.detailUrl);
    if (c.applyUrl) knownUrls.add(c.applyUrl);
  }
  const allLinks = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  for (const link of allLinks) {
    const href = parseAnchorHref(link[1]);
    const resolved = resolveSafeHttpsUrl(href, baseUrl);
    if (!resolved || knownUrls.has(resolved)) continue;
    const u = new URL(resolved);
    if (u.origin !== base.origin) continue;
    if (resolved === base.toString() || (u.pathname === base.pathname && !u.search)) continue;
    if (IGNORED_PATH_RE.test(u.pathname)) continue;
    if (!JOB_DETAIL_PATH_RE.test(`${u.pathname}${u.search}`)) continue;
    if (/\/apply\/?$/i.test(u.pathname) && knownUrls.size > 0) continue;

    if (!candidates.has(resolved)) {
      const label = cleanJobTitle(link[2]);
      candidates.set(resolved, {
        detailUrl: resolved,
        cardTitle: label && !/^(apply|details|view|read more|learn more)/i.test(label) ? label : undefined,
      });
      knownUrls.add(resolved);
    }
  }

  return [...candidates.values()];
}

async function runBoundedPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;
  async function runner() {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runner()));
  return results;
}

function buildInlineAiContext(html: string): string {
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ?? html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const visibleText = stripHtmlToText(mainMatch ? mainMatch[1] : html).slice(0, 12000);

  const scriptSnippets: string[] = [];
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const s of scripts) {
    const body = s[1].trim();
    if (/\b(title|role|position|responsibilities|requirements)\b/i.test(body)) {
      scriptSnippets.push(body.slice(0, 8000));
    }
  }
  const combinedScripts = scriptSnippets.join("\n").slice(0, 8000);

  return [visibleText, combinedScripts ? `\nEMBEDDED CAREER DATA:\n${combinedScripts}` : ""]
    .join("\n")
    .slice(0, 20000);
}

async function defaultAiExtract(params: {
  pageText: string;
  sourceUrl: string;
  companyHint: string;
}): Promise<AiExtractedCareerPage | null> {
  if (!process.env.GEMINI_API_KEY?.trim() && !process.env.ANTHROPIC_API_KEY?.trim()) {
    return null;
  }
  try {
    const res = await callStructuredJsonWithFailover({
      systemPrompt:
        "You extract real open job postings explicitly present in a company career page. Never invent jobs, URLs, locations, or details not stated in the page text.",
      prompt: `Extract every open role explicitly listed on this career page (${params.sourceUrl}, likely employer: ${params.companyHint}).
Return valid JSON:
{
  "companyName": string,
  "defaultLocation": string,
  "jobs": [
    {
      "title": string,
      "department": string,
      "location": string,
      "remoteType": "REMOTE_ONLY" | "HYBRID" | "ONSITE" | "ANY",
      "summary": string,
      "responsibilities": string[],
      "requirements": string[],
      "applyUrl": string,
      "externalId": string
    }
  ]
}
If no open jobs appear, return {"companyName": "", "defaultLocation": "", "jobs": []}.

SOURCE TEXT:
${params.pageText}`,
      schema: aiExtractedCareerPageSchema,
      temperature: 0.1,
      timeoutMs: 18_000,
    });
    return res.data;
  } catch {
    return null;
  }
}

/**
 * Automatically scrapes open job postings from any public HTTPS company or university career page.
 * Enforces SSRF checks, bounded subpage crawling, deterministic IDs, and zero-hallucination AI fallback.
 */
export async function scrapeCareerPage(
  input: {
    url: string;
    companyName?: string;
    defaultLocation?: string;
    maxJobs?: number;
    followDetailPages?: boolean;
  },
  deps: CareerPageAdapterDeps = {}
): Promise<CareerPageScrapeResult> {
  const parsedReq = careerPageIngestionRequestSchema.parse({ ...input, mode: "sync" });
  const fetcher =
    deps.fetchHtml ??
    ((targetUrl: string) =>
      fetchPublicHtmlSafe(targetUrl, {
        requireHttps: true,
        timeoutMs: 15_000,
        maxBytes: 2_000_000,
      }));

  const { html, finalUrl } = await fetcher(parsedReq.url);
  if (!deps.fetchHtml) {
    await assertSafePublicUrl(finalUrl, { requireHttps: true });
  } else if (!isSafePublicHttpUrl(finalUrl)) {
    throw new Error("Unsafe redirect destination.");
  }

  const companyName = inferPageCompanyName(html, finalUrl, parsedReq.companyName);
  const locationFallback = inferDefaultLocationFromPage(html, finalUrl, parsedReq.defaultLocation);
  const maxJobs = parsedReq.maxJobs;

  // 1. JSON-LD JobPosting schema
  const jsonLdJobs = extractJsonLdJobs(html, finalUrl, companyName, locationFallback);
  if (jsonLdJobs.length > 0) {
    return {
      sourceUrl: parsedReq.url,
      finalUrl,
      companyName,
      strategy: "json-ld",
      fetched: jsonLdJobs.length,
      selected: Math.min(jsonLdJobs.length, maxJobs),
      invalid: 0,
      jobs: jsonLdJobs.slice(0, maxJobs),
    };
  }

  // 2. Embedded structured client-side dataset (e.g. `const ROLES_DATA = [...]`)
  const scriptJobs = extractEmbeddedScriptJobs(html, finalUrl, companyName, locationFallback);
  if (scriptJobs.length > 0) {
    return {
      sourceUrl: parsedReq.url,
      finalUrl,
      companyName,
      strategy: "embedded-script",
      fetched: scriptJobs.length,
      selected: Math.min(scriptJobs.length, maxJobs),
      invalid: 0,
      jobs: scriptJobs.slice(0, maxJobs),
    };
  }

  // 2b. VC portfolio job cards (a16z / Greylock — server-rendered multi-company cards)
  const vcCards = extractVcPortfolioCards(new URL(finalUrl).hostname, html, finalUrl);
  if (vcCards && vcCards.length > 0) {
    return {
      sourceUrl: parsedReq.url,
      finalUrl,
      companyName,
      strategy: "portfolio-cards",
      fetched: vcCards.length,
      selected: Math.min(vcCards.length, maxJobs),
      invalid: 0,
      jobs: vcCards.slice(0, maxJobs),
    };
  }

  // 2c. Carbon's reverse-engineered public recruitment API (hostname-gated):
  // the Next.js careers app's HTML strategies find nothing, but its JSON
  // endpoint answers plain fetches. See carbonAdapter.ts.
  if ((CARBON_CAREERS_HOSTS as readonly string[]).includes(new URL(finalUrl).hostname)) {
    try {
      const carbonJobs = await fetchCarbonJobs(deps.fetchHtml ? undefined : fetch);
      if (carbonJobs.length > 0) {
        return {
          sourceUrl: parsedReq.url,
          finalUrl,
          companyName,
          strategy: "carbon-api",
          fetched: carbonJobs.length,
          selected: Math.min(carbonJobs.length, maxJobs),
          invalid: 0,
          jobs: carbonJobs.slice(0, maxJobs),
        };
      }
    } catch {
      // Fall through to generic strategies below.
    }
  }

  // 2d. Zoho Recruit career sites embed postings as JSON in a hidden
  // #moduleMeta input; the rendered links only exist after JS hydration.
  // See zohoAdapter.ts.
  if (new URL(finalUrl).hostname.endsWith("zohorecruit.com")) {
    const zohoJobs = extractZohoPostingJobs(html, new URL(finalUrl).origin, companyName);
    if (zohoJobs.length > 0) {
      return {
        sourceUrl: parsedReq.url,
        finalUrl,
        companyName,
        strategy: "zoho-embedded",
        fetched: zohoJobs.length,
        selected: Math.min(zohoJobs.length, maxJobs),
        invalid: 0,
        jobs: zohoJobs.slice(0, maxJobs),
      };
    }
  }

  // 2e. WordPress REST career post types (Watu `jobs`, Helium `app_career`):
  // attempted unconditionally (one types request, fails fast on non-WP
  // origins) because some WP sites no longer reference wp-json in <head>.
  // Skipped when a caller injects fetchHtml (tests use fixture HTML only).
  if (!deps.fetchHtml) {
    try {
      // The WP REST API may live on the pre-redirect origin (e.g. Watu
      // redirects watuafrica.com/careers to watu.com, but /wp-json is on
      // the former), so try the final URL first, then the requested URL.
      let wpJobs: RawIngestedJob[] = [];
      for (const origin of [...new Set([finalUrl, parsedReq.url])]) {
        try {
          wpJobs = await fetchWpJobs(origin, companyName);
          if (wpJobs.length > 0) break;
        } catch {
          wpJobs = [];
        }
      }
      if (wpJobs.length > 0) {
        return {
          sourceUrl: parsedReq.url,
          finalUrl,
          companyName,
          strategy: "wp-rest",
          fetched: wpJobs.length,
          selected: Math.min(wpJobs.length, maxJobs),
          invalid: 0,
          jobs: wpJobs.slice(0, maxJobs),
        };
      }
    } catch {
      // Fall through to generic strategies below.
    }
  }

  // 3. Individual job detail links crawl (e.g. WordPress /careers/job/... + /apply/?job_id=...)
  if (parsedReq.followDetailPages) {
    const candidates = discoverJobDetailCandidates(html, finalUrl).slice(0, Math.min(maxJobs, MAX_DETAIL_PAGES));
    if (candidates.length > 0) {
      let invalid = 0;
      const detailed = await runBoundedPool(candidates, DETAIL_CONCURRENCY, async (candidate): Promise<RawIngestedJob | null> => {
        try {
          const { html: detailHtml, finalUrl: detailFinalUrl } = await fetcher(candidate.detailUrl);
          const extracted = extractJobFromHtml(detailHtml, detailFinalUrl);

          const directApplyOnDetail = [...detailHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
            .map((m) => ({
              href: resolveSafeHttpsUrl(parseAnchorHref(m[1]), detailFinalUrl),
              label: stripHtmlToText(m[2]),
            }))
            .find((link) => link.href && /\/apply\b/i.test(link.href))?.href;

          const resolvedApplyUrl =
            candidate.applyUrl ?? directApplyOnDetail ?? detailFinalUrl;

          const rawDetailTitle = cleanJobTitle(extracted.title || candidate.cardTitle || "", companyName);
          const mergedTitle =
            candidate.cardExcerpt &&
            /^(college of|school of|faculty of|department of)/i.test(rawDetailTitle)
              ? cleanJobTitle(
                  `${candidate.cardTitle ?? rawDetailTitle} — ${candidate.cardExcerpt.split(":")[0]}`,
                  companyName
                )
              : /^apply(?:\s|$)/i.test(rawDetailTitle) && candidate.cardTitle
                ? cleanJobTitle(candidate.cardTitle, companyName)
                : rawDetailTitle;

          if (!mergedTitle || /^apply(?:\s*[-–—]|\s+now|$)/i.test(mergedTitle)) {
            invalid++;
            return null;
          }

          const descriptionParts = [
            candidate.cardExcerpt && !extracted.description.includes(candidate.cardExcerpt.slice(0, 40))
              ? candidate.cardExcerpt
              : "",
            extracted.description,
          ].filter(Boolean);
          const description = descriptionParts.join("\n\n").trim().slice(0, 12000);

          if (!mergedTitle || description.length < 40) {
            invalid++;
            return null;
          }

          const location =
            extracted.location || candidate.cardLocation || locationFallback;

          return {
            title: mergedTitle,
            company: companyName,
            description,
            location: location?.slice(0, 160),
            remoteType:
              extracted.remoteType !== "ANY"
                ? extracted.remoteType
                : inferRemoteType(`${mergedTitle} ${location ?? ""} ${description}`),
            atsPlatform: "OTHER",
            applicationUrl: resolvedApplyUrl,
            externalJobId: deterministicExternalId(finalUrl, `${mergedTitle}:${resolvedApplyUrl}`),
            sourceUrl: finalUrl,
          };
        } catch {
          if (candidate.cardTitle && candidate.cardExcerpt && candidate.cardExcerpt.length >= 40) {
            return {
              title: candidate.cardTitle,
              company: companyName,
              description: candidate.cardExcerpt,
              location: candidate.cardLocation || locationFallback,
              remoteType: inferRemoteType(`${candidate.cardTitle} ${candidate.cardExcerpt}`),
              atsPlatform: "OTHER",
              applicationUrl: candidate.applyUrl ?? candidate.detailUrl,
              externalJobId: deterministicExternalId(finalUrl, candidate.detailUrl),
              sourceUrl: finalUrl,
            };
          }
          invalid++;
          return null;
        }
      });

      const validJobs = detailed.filter((job): job is RawIngestedJob => job !== null);
      if (validJobs.length > 0) {
        return {
          sourceUrl: parsedReq.url,
          finalUrl,
          companyName,
          strategy: "detail-links",
          fetched: candidates.length,
          selected: validJobs.length,
          invalid,
          jobs: validJobs.slice(0, maxJobs),
        };
      }
    }
  }

  // 4. Linked public ATS board fallback
  const linkedAts = detectLinkedAtsSource(html);
  if (linkedAts) {
    try {
      const fetchBoard = deps.fetchBoard ?? fetchPublicBoard;
      const atsBatch = await fetchBoard(linkedAts);
      if (atsBatch.jobs.length > 0) {
        return {
          sourceUrl: parsedReq.url,
          finalUrl,
          companyName,
          strategy: "ats-board",
          fetched: atsBatch.fetched,
          selected: Math.min(atsBatch.jobs.length, maxJobs),
          invalid: atsBatch.invalid,
          jobs: atsBatch.jobs.slice(0, maxJobs).map((job) => ({
            ...job,
            company: resolveDisplayCompanyName(companyName, job.description),
            sourceUrl: finalUrl,
          })),
        };
      }
    } catch (error) {
      if (error instanceof BoardRequestError && error.transient) throw error;
    }
  }

  // 5. Zero-hallucination AI structured extraction on inline career cards
  const aiExtract = deps.extractWithAi ?? defaultAiExtract;
  const pageContext = buildInlineAiContext(html);
  if (pageContext.length >= 80) {
    const aiResult = await aiExtract({
      pageText: pageContext,
      sourceUrl: finalUrl,
      companyHint: companyName,
    });
    if (aiResult && aiResult.jobs.length > 0) {
      const normalizedHtml = pageContext.toLowerCase();
      const grounded = aiResult.jobs.filter((role) =>
        normalizedHtml.includes(role.title.toLowerCase().slice(0, Math.min(24, role.title.length)))
      );
      const resolvedCompany = resolveDisplayCompanyName(aiResult.companyName || companyName, pageContext);
      const mapped = mapStructuredObjectsToJobs(
        grounded,
        finalUrl,
        resolvedCompany,
        aiResult.defaultLocation || locationFallback
      );
      if (mapped.length > 0) {
        return {
          sourceUrl: parsedReq.url,
          finalUrl,
          companyName: resolvedCompany,
          strategy: "ai-structured",
          fetched: aiResult.jobs.length,
          selected: Math.min(mapped.length, maxJobs),
          invalid: aiResult.jobs.length - mapped.length,
          jobs: mapped.slice(0, maxJobs),
        };
      }
    }
  }

  return {
    sourceUrl: parsedReq.url,
    finalUrl,
    companyName,
    strategy: "ai-structured",
    fetched: 0,
    selected: 0,
    invalid: 0,
    jobs: [],
  };
}

/** Reads scheduled custom career pages (`platform = 'OTHER'`) for admin display. */
export async function listScheduledCareerPages() {
  return db.$queryRaw<
    Array<{
      id: string;
      url: string;
      enabled: boolean;
      nextRunAt: Date;
      intervalHours: number;
    }>
  >`
    SELECT id, board AS url, enabled, "nextRunAt", "intervalHours"
    FROM job_source_schedules
    WHERE platform::text = 'OTHER'
    ORDER BY enabled DESC, board
    LIMIT 100
  `;
}
