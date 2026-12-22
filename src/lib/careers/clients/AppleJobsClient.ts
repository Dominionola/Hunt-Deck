/**
 * Apple Jobs API client (from reverse-api-engineer).
 *
 * Fetches open roles from Apple's public job search API.
 * Mirrors the POST /api/v1/search endpoint used by jobs.apple.com.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// --- .env loader (no external dependency) ---
function loadEnv(): void {
  if (typeof process === "undefined" || !process.env) return; // Not Node.js
  
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    // .env fills names that are not already set in the environment
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

// Load .env on module initialization (only in Node.js)
if (typeof process !== "undefined" && process.env) {
  loadEnv();
}

const APPLE_JOBS_BASE_URL =
  process.env.APPLE_JOBS_BASE_URL || "https://jobs.apple.com";
const APPLE_JOBS_LOCALE = process.env.APPLE_JOBS_LOCALE || "en-gb";
const APPLE_JOBS_DEFAULT_LOCATION =
  process.env.APPLE_JOBS_DEFAULT_LOCATION || "postLocation-GBR";
// Optional: if Apple ever requires a session cookie, set it in .env as
// APPLE_JOBS_COOKIE="name=value; name2=value2" (not required for public search).
const APPLE_JOBS_COOKIE = process.env.APPLE_JOBS_COOKIE || "";

export interface AppleJobLocation {
  postLocationId: string;
  city: string;
  stateProvince: string;
  countryName: string;
  metro: string;
  region: string;
  name: string;
  countryID: string;
  level: number;
}

export interface AppleJobTeam {
  teamName: string;
  teamID: string;
  teamCode: string;
}

export interface AppleLocaleInfo {
  languageCode: string;
  dateFormat: string;
  defaultLocaleCode: string;
}

export interface AppleJobSearchResult {
  id: string;
  jobSummary: string;
  locations: AppleJobLocation[];
  positionId: string;
  postingDate: string;
  postingTitle: string;
  localeInfo: AppleLocaleInfo;
  postDateInGMT: string;
  transformedPostingTitle: string;
  reqId: string;
  managedPipelineRole: boolean;
  standardWeeklyHours: number;
  team: AppleJobTeam;
  type: string;
  homeOffice: boolean;
  jobPositionId: string;
  isMultiLocation: boolean;
  postExternal: boolean;
}

export interface AppleSearchResponse {
  res: {
    searchResults: AppleJobSearchResult[];
    totalRecords: number;
    talentLimitDetails?: unknown;
    talentRolesInfoById?: Record<string, unknown>;
  };
}

export interface SearchFilters {
  locations?: string[];
  teams?: string[];
  keywords?: string[];
  products?: string[];
  languageSkills?: string[];
}

export interface SearchRolesOptions {
  query?: string;
  filters?: SearchFilters;
  page?: number;
  locale?: string;
  sort?: "newest" | "relevance" | "";
  format?: {
    longDate?: string;
    mediumDate?: string;
  };
}

export interface RoleSummary {
  id: string;
  positionId: string;
  title: string;
  team: string;
  teamCode: string;
  locations: string[];
  postingDate: string;
  transformedPostingTitle: string;
  homeOffice: boolean;
  url: string;
}

export class AppleJobsClient {
  private baseUrl: string;
  private locale: string;
  private csrfToken: string | null = null;
  private cookie: string;

  constructor(options?: { baseUrl?: string; locale?: string; cookie?: string }) {
    this.baseUrl = (options?.baseUrl || APPLE_JOBS_BASE_URL).replace(/\/$/, "");
    this.locale = options?.locale || APPLE_JOBS_LOCALE;
    this.cookie = options?.cookie ?? APPLE_JOBS_COOKIE;
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      // A browser-like UA helps avoid basic bot blocking.
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Origin: this.baseUrl,
      Referer: `${this.baseUrl}/${this.locale}/search`,
    };
    if (this.csrfToken) {
      headers["X-Apple-CSRF-Token"] = this.csrfToken;
      headers["X-CSRF-Token"] = this.csrfToken;
    }
    if (this.cookie) {
      headers["Cookie"] = this.cookie;
    }
    return headers;
  }

  /**
   * Fetches a CSRF token from Apple's API. The public search endpoint currently
   * works without a token, but this keeps the client resilient if that changes.
   */
  async refreshCsrfToken(): Promise<string | null> {
    const url = `${this.baseUrl}/api/v1/CSRFToken`;
    const res = await fetch(url, {
      method: "GET",
      headers: this.buildHeaders(),
      credentials: "include",
    });
    if (!res.ok) {
      // Non-fatal: search may still work without CSRF.
      this.csrfToken = null;
      return null;
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text) as { token?: string; csrfToken?: string };
      this.csrfToken = json.token || json.csrfToken || null;
    } catch {
      // Endpoint may return an empty body/string.
      this.csrfToken = text.trim() || null;
    }
    return this.csrfToken;
  }

  private async request<T>(path: string, init: RequestInit, retry = true): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const res = await fetch(url, {
      ...init,
      headers: { ...this.buildHeaders(), ...(init.headers as Record<string, string> | undefined) },
    });

    if ((res.status === 401 || res.status === 403) && retry) {
      // Re-auth/refresh flow: refresh CSRF token (and rely on any cookies in env) then retry once.
      await this.refreshCsrfToken();
      return this.request<T>(path, init, false);
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `Apple Jobs API ${init.method || "GET"} ${path} failed: ${res.status} ${res.statusText}${body ? ` - ${body.slice(0, 300)}` : ""}`,
      );
    }

    return (await res.json()) as T;
  }

  /**
   * Search open roles. Mirrors the POST /api/v1/search endpoint used by the
   * jobs.apple.com search page.
   */
  async searchRoles(options: SearchRolesOptions = {}): Promise<AppleSearchResponse> {
    const body = {
      query: options.query ?? "",
      filters: {
        locations: options.filters?.locations ?? [APPLE_JOBS_DEFAULT_LOCATION],
        ...(options.filters?.teams ? { teams: options.filters.teams } : {}),
        ...(options.filters?.keywords ? { keywords: options.filters.keywords } : {}),
        ...(options.filters?.products ? { products: options.filters.products } : {}),
        ...(options.filters?.languageSkills
          ? { languageSkills: options.filters.languageSkills }
          : {}),
      },
      page: options.page ?? 1,
      locale: options.locale ?? this.locale,
      sort: options.sort ?? "newest",
      format: {
        longDate: options.format?.longDate ?? "MMMM D, YYYY",
        mediumDate: options.format?.mediumDate ?? "MMM D, YYYY",
      },
    };

    return this.request<AppleSearchResponse>("/api/v1/search", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  /**
   * Convenience: returns a simplified role summary (title, location, team, url).
   */
  static toRoleSummary(role: AppleJobSearchResult, locale = APPLE_JOBS_LOCALE): RoleSummary {
    const locations = (role.locations || []).map((l) => {
      const parts = [l.city, l.stateProvince, l.countryName || l.name].filter(Boolean);
      return parts.length > 0 ? parts.join(", ") : l.name;
    });
    return {
      id: role.id,
      positionId: role.positionId,
      title: role.postingTitle,
      team: role.team?.teamName ?? "",
      teamCode: role.team?.teamCode ?? "",
      locations,
      postingDate: role.postingDate,
      transformedPostingTitle: role.transformedPostingTitle,
      homeOffice: role.homeOffice,
      url: `https://jobs.apple.com/${locale}/details/${role.positionId}/${role.transformedPostingTitle}`,
    };
  }

  /**
   * Fetch all pages for a given search. Be mindful of rate limits; this is
   * intended for modest result sets (e.g. a single country filter).
   */
  async getAllRoles(options: Omit<SearchRolesOptions, "page"> = {}): Promise<RoleSummary[]> {
    const first = await this.searchRoles({ ...options, page: 1 });
    const total = first.res.totalRecords;
    const pageSize = first.res.searchResults.length || 20;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const all: AppleJobSearchResult[] = [...first.res.searchResults];
    for (let page = 2; page <= totalPages; page++) {
      const next = await this.searchRoles({ ...options, page });
      all.push(...next.res.searchResults);
      // small delay to be polite
      await new Promise((r) => setTimeout(r, 200));
    }

    const locale = options.locale ?? this.locale;
    return all.map((r) => AppleJobsClient.toRoleSummary(r, locale));
  }
}

export const appleJobsClient = new AppleJobsClient();