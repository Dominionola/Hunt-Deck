import dns from "node:dns/promises";
import net from "node:net";
import { resolveDisplayCompanyName } from "@/services/contacts/contactIntelligenceService";

export interface ExtractedExternalJob {
  title: string;
  company: string;
  location: string;
  remoteType: "ANY" | "REMOTE_ONLY" | "HYBRID" | "ONSITE";
  description: string;
  extractedVia: "json-ld" | "html-text";
  warning?: string;
}

export class ExternalJobFetchError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.name = "ExternalJobFetchError";
    this.status = status;
  }
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe80")) {
      return true;
    }
    if (normalized.startsWith("::ffff:")) {
      return isPrivateIp(normalized.slice("::ffff:".length));
    }
  }
  return false;
}

/** Rejects non-HTTP(S) URLs, embedded credentials, and local/private hostnames. */
export function isSafePublicHttpUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }

  if (net.isIP(host) && isPrivateIp(host)) {
    return false;
  }

  return true;
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : "";
    });
}

export function stripHtmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

  const withLineBreaks = withoutNoise
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n");

  const stripped = decodeHtmlEntities(withLineBreaks.replace(/<[^>]+>/g, " "));
  return stripped
    .split("\n")
    .map((line) => line.replace(/[ \t\r]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function inferCompanyFromUrl(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, "");
    const parts = host.split(".");
    const base = parts[0] || host;
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return "";
  }
}

export function inferRemoteType(text: string): ExtractedExternalJob["remoteType"] {
  const lower = text.toLowerCase();
  if (/\b(fully\s+remote|100%\s+remote|remote[\s-]only|work\s+from\s+anywhere)\b/.test(lower)) {
    return "REMOTE_ONLY";
  }
  if (/\bhybrid\b/.test(lower)) {
    return "HYBRID";
  }
  if (/\b(on[\s-]?site|in[\s-]?office)\b/.test(lower)) {
    return "ONSITE";
  }
  if (/\bremote\b/.test(lower)) {
    return "REMOTE_ONLY";
  }
  return "ANY";
}

export function findAllJobPostingJsonLd(node: unknown): Record<string, unknown>[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) {
    return node.flatMap((item) => findAllJobPostingJsonLd(item));
  }

  const record = node as Record<string, unknown>;
  const typeValue = record["@type"];
  const types = Array.isArray(typeValue) ? typeValue : [typeValue];
  const matches: Record<string, unknown>[] = [];
  if (types.some((t) => typeof t === "string" && t.toLowerCase() === "jobposting")) {
    matches.push(record);
  }
  if (Array.isArray(record["@graph"])) {
    matches.push(...findAllJobPostingJsonLd(record["@graph"]));
  }
  return matches;
}

function findJobPostingJsonLd(node: unknown): Record<string, unknown> | null {
  return findAllJobPostingJsonLd(node)[0] ?? null;
}

export function extractLocationFromJsonLd(jobLocation: unknown): string {
  if (!jobLocation) return "";
  const first = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
  if (typeof first === "string") return first.trim();
  if (!first || typeof first !== "object") return "";
  const address = (first as Record<string, unknown>).address;
  if (typeof address === "string") return address.trim();
  if (!address || typeof address !== "object") return "";
  const addr = address as Record<string, unknown>;
  return [addr.addressLocality, addr.addressRegion, addr.addressCountry]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(", ");
}

export function extractMetaContent(html: string, nameOrProp: string): string {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re1 = new RegExp(
    `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
    "i"
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`,
    "i"
  );
  const match = html.match(re1) ?? html.match(re2);
  return match ? decodeHtmlEntities(match[1].trim()) : "";
}

/** Extracts structured or readable job fields from an external HTML page. */
export function extractJobFromHtml(html: string, sourceUrl: string): ExtractedExternalJob {
  const ldMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const match of ldMatches) {
    try {
      const parsed = JSON.parse(match[1].trim()) as unknown;
      const jobLd = findJobPostingJsonLd(parsed);
      if (jobLd) {
        const title = typeof jobLd.title === "string" ? decodeHtmlEntities(jobLd.title.trim()) : "";
        const org = jobLd.hiringOrganization as Record<string, unknown> | undefined;
        const rawDesc = typeof jobLd.description === "string" ? jobLd.description : "";
        const description = stripHtmlToText(rawDesc).slice(0, 12000);
        const company = resolveDisplayCompanyName(
          (org && typeof org.name === "string" ? decodeHtmlEntities(org.name.trim()) : "") ||
            inferCompanyFromUrl(sourceUrl),
          description
        );
        const location = extractLocationFromJsonLd(jobLd.jobLocation);
        const isTelecommute =
          typeof jobLd.jobLocationType === "string" &&
          jobLd.jobLocationType.toUpperCase() === "TELECOMMUTE";
        const remoteType = isTelecommute
          ? "REMOTE_ONLY"
          : inferRemoteType(`${title} ${location} ${description}`);

        if (title && description.length >= 30) {
          return {
            title,
            company,
            location,
            remoteType,
            description,
            extractedVia: "json-ld",
          };
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks and continue
    }
  }

  const ogTitle = extractMetaContent(html, "og:title");
  const ogSiteName = extractMetaContent(html, "og:site_name");
  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);

  const rawTitle =
    ogTitle ||
    (h1Match ? stripHtmlToText(h1Match[1]) : "") ||
    (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1].trim()) : "");

  const bodyMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ?? html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const text = stripHtmlToText(bodyMatch ? bodyMatch[1] : html).slice(0, 12000);
  const company = resolveDisplayCompanyName(ogSiteName || inferCompanyFromUrl(sourceUrl), text);
  const remoteType = inferRemoteType(`${rawTitle} ${text}`);

  const warning =
    text.length < 80
      ? "This page rendered minimal text (it may require JavaScript). Paste the full job description below before importing."
      : "Review the extracted title and description—if this is a multi-role careers page, keep only the specific role you want to target.";

  return {
    title: rawTitle.slice(0, 180),
    company: company.slice(0, 140),
    location: "",
    remoteType,
    description: text,
    extractedVia: "html-text",
    warning,
  };
}

export interface FetchPublicHtmlOptions {
  fetcher?: typeof fetch;
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string }>>;
  timeoutMs?: number;
  maxBytes?: number;
  requireHttps?: boolean;
}

/** Ensures a URL uses public HTTP(S) and resolves strictly to public IP addresses. */
export async function assertSafePublicUrl(
  rawUrl: string,
  options: Pick<FetchPublicHtmlOptions, "dnsLookup" | "requireHttps"> = {}
): Promise<URL> {
  if (!isSafePublicHttpUrl(rawUrl)) {
    throw new ExternalJobFetchError("Only public http:// or https:// URLs can be imported.", 400);
  }
  const parsed = new URL(rawUrl);
  if (options.requireHttps && parsed.protocol !== "https:") {
    throw new ExternalJobFetchError("Only public https:// URLs are allowed.", 400);
  }
  const lookup = options.dnsLookup ?? ((host: string) => dns.lookup(host, { all: true }));
  try {
    const records = await lookup(parsed.hostname);
    if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
      throw new ExternalJobFetchError("Private or local network URLs are not allowed.", 400);
    }
  } catch (err) {
    if (err instanceof ExternalJobFetchError) throw err;
    throw new ExternalJobFetchError(
      "Could not resolve that domain. Check the URL or paste the job description manually.",
      422
    );
  }
  return parsed;
}

/** Fetches a public HTML page safely, validating every redirect hop against SSRF rules. */
export async function fetchPublicHtmlSafe(
  rawUrl: string,
  options: FetchPublicHtmlOptions = {}
): Promise<{ html: string; finalUrl: string }> {
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  let currentUrl = (await assertSafePublicUrl(rawUrl, options)).toString();

  for (let hop = 0; hop < 4; hop++) {
    let response: Response;
    try {
      response = await fetcher(currentUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; HuntDeckJobImporter/1.0)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ExternalJobFetchError(
        "Could not reach that page in time. You can still paste the job title and description directly below.",
        422
      );
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new ExternalJobFetchError("The site returned an incomplete redirect.", 422);
      }
      const nextUrl = new URL(location, currentUrl).toString();
      await assertSafePublicUrl(nextUrl, options);
      currentUrl = nextUrl;
      continue;
    }

    if (!response.ok) {
      throw new ExternalJobFetchError(
        `The site returned HTTP ${response.status} (some boards block automated previews). Paste the job description below to import it anyway.`,
        422
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType && !/html|text|xml/i.test(contentType)) {
      throw new ExternalJobFetchError(
        "That URL does not point to a readable web page. Paste the job description below instead.",
        422
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      const text = (await response.text()).slice(0, maxBytes);
      return { html: text, finalUrl: currentUrl };
    }

    const decoder = new TextDecoder();
    let html = "";
    let bytes = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
    return { html, finalUrl: currentUrl };
  }

  throw new ExternalJobFetchError("Too many redirects while loading that career page.", 422);
}

/** Fetches a public job URL safely and extracts title, company, and description. */
export async function fetchAndExtractExternalJob(url: string): Promise<ExtractedExternalJob> {
  const { html, finalUrl } = await fetchPublicHtmlSafe(url, {
    timeoutMs: 10_000,
    maxBytes: 1_500_000,
  });
  return extractJobFromHtml(html, finalUrl);
}
