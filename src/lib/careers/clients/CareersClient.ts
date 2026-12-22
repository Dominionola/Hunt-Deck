/**
 * Jobs board API client (CareersClient from reverse-api-engineer).
 *
 * Discovers open roles from a careers page URL. Supports Lever (jobs.lever.co)
 * and Greenhouse (boards.greenhouse.io / boards-api.greenhouse.io) public APIs.
 *
 * Credentials: none required (public endpoints). .env is loaded for consistency
 * and to support optional overrides without code changes.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// --- .env loader (no external deps) ---
function loadDotEnv(): void {
  if (typeof process === "undefined" || !process.env) return; // Not Node.js
  
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;
  
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    // .env fills names not already set in the environment
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

// Load .env on module initialization (only in Node.js)
if (typeof process !== "undefined" && process.env) {
  loadDotEnv();
}

export interface OpenRole {
  id: string;
  title: string;
  location: string;
  team: string;
  department?: string;
  url: string;
  applyUrl?: string;
  source: "lever" | "greenhouse";
}

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl: string;
  categories: {
    location?: string;
    team?: string;
    department?: string;
    commitment?: string;
    allLocations?: string[];
  };
}

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location: { name: string };
  updated_at: string;
  internal_job_id: number;
}

interface GreenhouseJobsResponse {
  jobs: GreenhouseJob[];
}

interface GreenhouseDepartment {
  id: number;
  name: string;
  parent_id: number | null;
  child_ids: number[];
  jobs: GreenhouseJob[];
}

interface GreenhouseDepartmentsResponse {
  departments: GreenhouseDepartment[];
}

export interface FetchRolesOptions {
  /** Company/board slug (e.g. "airbnb"). Derived from URL if omitted. */
  slug?: string;
  /** Limit number of roles returned. */
  limit?: number;
  /** Request timeout in ms. Default 15000. */
  timeoutMs?: number;
}

export class CareersApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly source?: string,
  ) {
    super(message);
    this.name = "CareersApiError";
  }
}

async function fetchJson<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "application/json, text/plain, */*",
        "user-agent": "reverse-api-careers-client/1.0",
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new CareersApiError(
        `HTTP ${res.status} ${res.statusText} for ${url}${body ? `: ${body.slice(0, 200)}` : ""}`,
        res.status,
        url,
      );
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function parseSlugFromUrl(input: string): { slug: string; platformHint: "lever" | "greenhouse" | "unknown" } {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    // treat as slug
    return { slug: input.replace(/^\/+|\/+$/g, ""), platformHint: "unknown" };
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (host.includes("lever.co")) {
    // jobs.lever.co/{slug} or api.lever.co/v0/postings/{slug}
    if (host.startsWith("api.")) {
      const idx = parts.indexOf("postings");
      const slug = idx >= 0 ? parts[idx + 1] : parts[0];
      return { slug: slug || "", platformHint: "lever" };
    }
    return { slug: parts[0] || "", platformHint: "lever" };
  }

  if (host.includes("greenhouse.io")) {
    // boards.greenhouse.io/{slug} or boards-api.greenhouse.io/v1/boards/{slug}/...
    const idx = parts.indexOf("boards");
    if (idx >= 0 && parts[idx + 1]) return { slug: parts[idx + 1], platformHint: "greenhouse" };
    return { slug: parts[0] || "", platformHint: "greenhouse" };
  }

  // Generic careers page: try to infer slug from path or host
  // e.g. careers.airbnb.com -> "airbnb"
  const hostParts = host.split(".");
  const ignored = new Set(["www", "careers", "jobs", "job", "boards", "api"]);
  const candidate = hostParts.find((p) => !ignored.has(p) && p.length > 2) || parts[0] || "";
  return { slug: candidate, platformHint: "unknown" };
}

export class CareersClient {
  private readonly timeoutMs: number;

  constructor(options?: { timeoutMs?: number }) {
    this.timeoutMs = options?.timeoutMs ?? 15000;
  }

  /**
   * Fetch open roles from a Lever board.
   * API: GET https://api.lever.co/v0/postings/{slug}?mode=json
   * Public, no auth. Returns published postings.
   */
  async fetchLeverRoles(slug: string, limit?: number): Promise<OpenRole[]> {
    const base = process.env.LEVER_API_BASE_URL?.replace(/\/$/, "") || "https://api.lever.co/v0/postings";
    const url = new URL(`${base}/${encodeURIComponent(slug)}`);
    url.searchParams.set("mode", "json");
    if (limit && limit > 0) url.searchParams.set("limit", String(limit));

    const postings = await fetchJson<LeverPosting[]>(url.toString(), this.timeoutMs);
    if (!Array.isArray(postings)) {
      throw new CareersApiError("Unexpected Lever API response shape (expected array)", undefined, "lever");
    }
    return postings.map((p) => ({
      id: p.id,
      title: p.text,
      location: p.categories?.location || p.categories?.allLocations?.[0] || "",
      team: p.categories?.team || p.categories?.department || "",
      department: p.categories?.department,
      url: p.hostedUrl,
      applyUrl: p.applyUrl,
      source: "lever" as const,
    }));
  }

  /**
   * Fetch open roles from a Greenhouse board.
   * API: GET https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=false
   * Public, no auth. Department/team is resolved via the departments endpoint.
   */
  async fetchGreenhouseRoles(slug: string, limit?: number): Promise<OpenRole[]> {
    const base = process.env.GREENHOUSE_API_BASE_URL?.replace(/\/$/, "") || "https://boards-api.greenhouse.io/v1/boards";
    const jobsUrl = `${base}/${encodeURIComponent(slug)}/jobs?content=false`;
    const deptsUrl = `${base}/${encodeURIComponent(slug)}/departments`;

    const [jobsResp, deptsResp] = await Promise.all([
      fetchJson<GreenhouseJobsResponse>(jobsUrl, this.timeoutMs),
      fetchJson<GreenhouseDepartmentsResponse>(deptsUrl, this.timeoutMs).catch(() => ({ departments: [] as GreenhouseDepartment[] })),
    ]);

    const jobs = jobsResp.jobs || [];
    const jobToTeam = this.buildGreenhouseJobTeamMap(deptsResp.departments || []);

    const roles: OpenRole[] = jobs.map((j) => {
      const teamInfo = jobToTeam.get(j.id);
      return {
        id: String(j.id),
        title: j.title,
        location: j.location?.name || "",
        team: teamInfo?.team || teamInfo?.department || "",
        department: teamInfo?.department,
        url: j.absolute_url,
        source: "greenhouse" as const,
      };
    });

    return typeof limit === "number" && limit > 0 ? roles.slice(0, limit) : roles;
  }

  /**
   * Build a map of job id -> {team, department}.
   * Greenhouse departments are hierarchical; leaf departments with jobs are treated as "team",
   * and their top-level ancestor as "department". Falls back sensibly when flat.
   */
  private buildGreenhouseJobTeamMap(
    departments: GreenhouseDepartment[],
  ): Map<number, { team: string; department: string }> {
    const byId = new Map<number, GreenhouseDepartment>();
    for (const d of departments) byId.set(d.id, d);

    const topLevelName = (dept: GreenhouseDepartment): string => {
      let cur: GreenhouseDepartment | undefined = dept;
      const seen = new Set<number>();
      while (cur && cur.parent_id != null && !seen.has(cur.id)) {
        seen.add(cur.id);
        const parent = byId.get(cur.parent_id);
        if (!parent) break;
        cur = parent;
      }
      return cur?.name || dept.name;
    };

    const map = new Map<number, { team: string; department: string }>();
    for (const d of departments) {
      const deptName = topLevelName(d);
      const teamName = d.name;
      for (const job of d.jobs || []) {
        // Prefer the most specific (deepest) department assignment; first write wins
        // but we also prefer a non-generic leaf over a top-level bucket.
        if (!map.has(job.id)) {
          map.set(job.id, { team: teamName, department: deptName });
        } else {
          // If existing is a top-level bucket and this is more specific, override
          const existing = map.get(job.id)!;
          if (existing.team === existing.department && teamName !== deptName) {
            map.set(job.id, { team: teamName, department: deptName });
          }
        }
      }
    }
    return map;
  }

  /**
   * Fetch open roles from a careers page URL or slug.
   *
   * Strategy:
   * - If the URL/slug hints Lever, try Lever first, then Greenhouse.
   * - If it hints Greenhouse, try Greenhouse first, then Lever.
   * - If unknown, try Lever then Greenhouse.
   *
   * This makes the client resilient to the common case where a company uses
   * Greenhouse even if a Lever-style URL was supplied (e.g. airbnb).
   */
  async fetchOpenRoles(input: string, options?: Omit<FetchRolesOptions, "slug">): Promise<OpenRole[]> {
    const { slug, platformHint } = parseSlugFromUrl(input);
    if (!slug) throw new CareersApiError(`Could not determine board slug from input: ${input}`);

    const timeoutMs = options?.timeoutMs ?? this.timeoutMs;
    const limit = options?.limit;
    const client = timeoutMs !== this.timeoutMs ? new CareersClient({ timeoutMs }) : this;

    const tryLever = async () => client.fetchLeverRoles(slug, limit);
    const tryGreenhouse = async () => client.fetchGreenhouseRoles(slug, limit);

    const order: Array<"lever" | "greenhouse"> =
      platformHint === "greenhouse" ? ["greenhouse", "lever"] :
      platformHint === "lever" ? ["lever", "greenhouse"] :
      ["lever", "greenhouse"];

    const errors: string[] = [];
    for (const platform of order) {
      try {
        const roles = platform === "lever" ? await tryLever() : await tryGreenhouse();
        if (roles.length > 0) return roles;
        errors.push(`${platform}: returned 0 roles`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${platform}: ${msg}`);
        // continue to fallback
      }
    }

    // If both returned empty (not errors), return empty array.
    const allEmpty = errors.length > 0 && errors.every((e) => e.includes("returned 0 roles"));
    if (allEmpty) return [];

    throw new CareersApiError(
      `Could not fetch roles for "${slug}". Attempts: ${errors.join(" | ")}`,
    );
  }
}

export const careersClient = new CareersClient();