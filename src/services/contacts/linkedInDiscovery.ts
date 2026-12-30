/**
 * Hunt Deck — Hiring Manager & Team Lead LinkedIn Profile Discovery
 * 
 * Implements PRD Module 9.3.3 Item 2:
 * Parses public LinkedIn profile metadata surfaced via Google Dorks
 * without direct scraping, preventing account bans and Terms of Service violations:
 *  - Categorizes into: hiring_manager, team_lead, executive, potential_referral
 *  - Extracts clean fullName, sanitized current title, and canonical LinkedIn URL
 */

import { buildDorkQuerySet } from "../search/dorkQueryBuilder";
import { executeDorkSearch, type SearchResultItem } from "../search/serpApiClient";

export type ContactRoleType =
  | "hiring_manager"
  | "team_lead"
  | "executive"
  | "potential_referral"
  | "recruiter";

export interface DiscoveredContact {
  fullName: string;
  title: string;
  companyName: string;
  linkedinUrl: string;
  roleType: ContactRoleType;
  department: string;
  summarySnippet: string;
}

export interface PeopleSearchShortcut {
  id: string;
  label: string;
  roleType: ContactRoleType;
  description: string;
  linkedInSearchUrl: string;
  googleXrayUrl: string;
}

/**
 * Strips parenthetical tech stacks / vendor names (e.g. "(Postgres & Supabase)")
 * and seniority prefixes so people-search queries never leak third-party company
 * names like "Supabase" into a search for another employer.
 */
export function extractCleanRoleFocus(roleTitle: string): string {
  const cleaned = roleTitle
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\s[-–—|/]\s.*$/, " ")
    .replace(/\b(senior|sr\.?|staff|principal|junior|jr\.?|mid(?:-level)?|lead|ii|iii|iv)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Engineering";
}

function normalizeCompanyToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|technologies|technology|labs|hq)\b/g, " ")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function normalizeDomainRoot(domain?: string): string {
  if (!domain) return "";
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  const root = host.split(".")[0] ?? "";
  return root.replace(/[^a-z0-9]/g, "");
}

function textMatchesCompany(text: string, targetToken: string, domainRoot: string): boolean {
  if (!text) return false;
  const compact = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (targetToken.length >= 3 && compact.includes(targetToken)) return true;
  if (domainRoot.length >= 3 && compact.includes(domainRoot)) return true;
  return false;
}

/**
 * Verifies that a Treg people-search result actually belongs to the target employer,
 * preventing third-party vendor employees (e.g. Supabase staff for a "Postgres & Supabase" role)
 * from being misattributed to the hiring company.
 */
export function tregPersonMatchesCompany(
  item: TregPersonItem,
  companyName: string,
  companyDomain?: string
): boolean {
  const targetToken = normalizeCompanyToken(companyName);
  const domainRoot = normalizeDomainRoot(companyDomain);
  if (targetToken.length < 2 && domainRoot.length < 2) return false;

  const explicitCompanyFields = [
    item.company,
    item.company_name,
    item.current_company,
    item.organization,
    item.employer,
    item.company_domain,
    item.domain,
  ]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  // If the provider gave an explicit employer/domain field, it MUST match the target company.
  if (explicitCompanyFields.length > 0) {
    return explicitCompanyFields.some((field) =>
      textMatchesCompany(field, targetToken, domainRoot)
    );
  }

  // Otherwise require the target company to appear in headline/title/summary/snippet.
  const fallbackText = [item.headline, item.title, item.job_title, item.summary, item.snippet]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ");
  return textMatchesCompany(fallbackText, targetToken, domainRoot);
}

/**
 * Generates direct 1-click LinkedIn People Search & Google X-Ray URLs
 * so users can always find real employees to message even without paid search keys.
 */
export function buildPeopleSearchShortcuts(
  companyName: string,
  roleTitle: string
): PeopleSearchShortcut[] {
  const cleanCompany = companyName.trim();
  const isOpaque =
    !cleanCompany ||
    /^[a-f0-9]{10,32}$/i.test(cleanCompany) ||
    /^[0-9]+$/.test(cleanCompany) ||
    cleanCompany.toLowerCase() === "confidential employer";
  if (isOpaque) return [];

  const roleFocus = extractCleanRoleFocus(roleTitle);

  const makeShortcut = (
    id: string,
    label: string,
    roleType: ContactRoleType,
    description: string,
    keywords: string,
    xrayTitleClause: string
  ): PeopleSearchShortcut => ({
    id,
    label,
    roleType,
    description,
    linkedInSearchUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(
      `${keywords} ${cleanCompany}`
    )}`,
    googleXrayUrl: `https://www.google.com/search?q=${encodeURIComponent(
      `site:linkedin.com/in "${cleanCompany}" ${xrayTitleClause}`
    )}`,
  });

  return [
    makeShortcut(
      "hiring-manager",
      "Hiring Managers",
      "hiring_manager",
      `Engineering Managers & Directors at ${cleanCompany}`,
      `Engineering Manager ${roleFocus}`,
      '("Engineering Manager" OR "Director of Engineering" OR "Head of Engineering")'
    ),
    makeShortcut(
      "team-lead",
      "Team Leads & Senior Peers",
      "team_lead",
      `Staff/Lead Engineers who can refer you internally`,
      `Lead ${roleFocus}`,
      '("Staff Engineer" OR "Tech Lead" OR "Principal Engineer")'
    ),
    makeShortcut(
      "recruiter",
      "Technical Recruiters",
      "recruiter",
      `Recruiters & Talent Partners hiring for ${roleTitle}`,
      `Technical Recruiter`,
      '("Technical Recruiter" OR "Talent Acquisition" OR "Recruiting")'
    ),
  ];
}

export interface TregPersonItem {
  full_name?: string;
  name?: string;
  title?: string;
  job_title?: string;
  headline?: string;
  company?: string;
  company_name?: string;
  current_company?: string;
  organization?: string;
  employer?: string;
  company_domain?: string;
  domain?: string;
  linkedin_url?: string;
  linkedin?: string;
  url?: string;
  profile_url?: string;
  summary?: string;
  snippet?: string;
}

/**
 * Optional Treg (https://treg.to / https://github.com/superdesigndev/treg)
 * pay-per-call people search gateway. Only runs when TREG_API_KEY is configured.
 * Uses Treg's real call contract: POST https://treg.to/call/<endpoint-id> with X-Treg-Token.
 */
async function discoverViaTreg(
  companyName: string,
  roleTitle: string,
  companyDomain?: string
): Promise<DiscoveredContact[]> {
  const apiKey = process.env.TREG_API_KEY?.trim();
  if (!apiKey) return [];

  const baseUrl = (process.env.TREG_BASE_URL || "https://treg.to").replace(/\/+$/, "");
  // Recommended routed endpoint from https://treg.to/app#platform/people: "treg.people.search"
  const endpointId = process.env.TREG_PEOPLE_SEARCH_TOOL?.trim();
  if (!endpointId || endpointId.startsWith("<")) return [];

  const cleanCompany = companyName.trim();
  const roleFocus = extractCleanRoleFocus(roleTitle);
  const roleQuery = `"${cleanCompany}" (${roleFocus} OR "Engineering Manager" OR "Technical Recruiter" OR "Tech Lead")`;

  const payload = companyDomain
    ? {
        company: cleanCompany,
        company_name: cleanCompany,
        company_domain: companyDomain,
        q: roleQuery,
        limit: 6,
      }
    : {
        company: cleanCompany,
        company_name: cleanCompany,
        q: roleQuery,
        limit: 6,
      };

  try {
    const res = await fetch(`${baseUrl}/call/${encodeURIComponent(endpointId)}`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "Content-Type": "application/json",
        "X-Treg-Token": apiKey,
        "X-Treg-Route-Max-Cost": process.env.TREG_MAX_COST_USD || "0.05",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) return [];
    const data = (await res.json()) as {
      output?: { people?: TregPersonItem[]; results?: TregPersonItem[] };
      results?: TregPersonItem[];
      people?: TregPersonItem[];
      data?: { people?: TregPersonItem[]; results?: TregPersonItem[] };
    };
    const items =
      data.output?.people ??
      data.output?.results ??
      data.results ??
      data.people ??
      data.data?.people ??
      data.data?.results ??
      [];

    return items
      .filter(
        (item) =>
          Boolean(item.full_name || item.name) &&
          tregPersonMatchesCompany(item, cleanCompany, companyDomain)
      )
      .slice(0, 6)
      .map((item) => {
        const fullName = (item.full_name || item.name || "Hiring Lead").trim();
        const title = (item.title || item.job_title || item.headline || "Engineering Lead").trim();
        const tLower = title.toLowerCase();
        const roleType: ContactRoleType = tLower.includes("recruiter") || tLower.includes("talent")
          ? "recruiter"
          : tLower.includes("cto") || tLower.includes("vp") || tLower.includes("chief")
          ? "executive"
          : tLower.includes("manager") || tLower.includes("director") || tLower.includes("head")
          ? "hiring_manager"
          : "team_lead";

        return {
          fullName,
          title,
          companyName,
          linkedinUrl: item.linkedin_url || item.linkedin || item.url || item.profile_url || "",
          roleType,
          department: roleType === "recruiter" ? "Talent" : "Engineering",
          summarySnippet: item.summary || item.snippet || `${title} at ${companyName}`,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Parses full name and title from standard LinkedIn search snippet format:
 * "First Last - Job Title - Company Name | LinkedIn"
 */
export function parseLinkedInSnippet(
  item: SearchResultItem,
  companyName: string
): DiscoveredContact | null {
  if (!item.isLinkedInProfile) return null;

  // Verify the LinkedIn result actually mentions the target company to prevent cross-company leaks.
  const targetToken = normalizeCompanyToken(companyName);
  if (
    targetToken.length >= 3 &&
    !textMatchesCompany(`${item.title} ${item.snippet}`, targetToken, "")
  ) {
    return null;
  }

  // Typical title: "David Singleton - Chief Technology Officer - Stripe | LinkedIn"
  const titleClean = item.title.replace(/\s*\|\s*LinkedIn$/i, "").trim();
  const parts = titleClean.split(/\s*[-–—|]\s*/);

  let fullName = parts[0]?.trim() || "Engineering Leader";
  const title = parts[1]?.trim() || "Technical Lead";

  // Sanitize name if title prefix leaked
  fullName = fullName.replace(/^(?:Dr\.|Mr\.|Ms\.|Mrs\.)\s+/i, "");

  // Infer role category
  const titleLower = title.toLowerCase();
  let roleType: ContactRoleType = "potential_referral";

  if (titleLower.includes("manager") || titleLower.includes("director") || titleLower.includes("head of")) {
    roleType = "hiring_manager";
  } else if (titleLower.includes("cto") || titleLower.includes("vp") || titleLower.includes("chief")) {
    roleType = "executive";
  } else if (titleLower.includes("lead") || titleLower.includes("staff") || titleLower.includes("principal")) {
    roleType = "team_lead";
  } else if (titleLower.includes("recruiter") || titleLower.includes("talent")) {
    roleType = "recruiter";
  }

  // Infer department
  let department = "Engineering";
  if (titleLower.includes("engineer") || titleLower.includes("systems") || titleLower.includes("infrastructure")) {
    department = "Engineering";
  } else if (titleLower.includes("product") && !titleLower.includes("engineering")) {
    department = "Product";
  } else if (titleLower.includes("design")) {
    department = "Design";
  } else if (titleLower.includes("data") || titleLower.includes("ml") || titleLower.includes("ai")) {
    department = "Data & AI";
  } else if (titleLower.includes("talent") || titleLower.includes("recruiting")) {
    department = "Talent";
  }

  return {
    fullName,
    title,
    companyName,
    linkedinUrl: item.link,
    roleType,
    department,
    summarySnippet: item.snippet,
  };
}

/**
 * Discovers likely hiring managers and referral contacts for a target company and role.
 * Prefers Treg unified gateway (TREG_API_KEY) when configured, then SerpAPI Google Dorks.
 */
export async function discoverKeyContacts(
  companyName: string,
  roleTitle: string,
  companyDomain?: string
): Promise<DiscoveredContact[]> {
  const tregContacts = await discoverViaTreg(companyName, roleTitle, companyDomain);
  if (tregContacts.length > 0) {
    return tregContacts;
  }

  const querySet = buildDorkQuerySet({
    companyName,
    roleTitle,
  });

  const discoveredContacts: DiscoveredContact[] = [];
  const seenUrls = new Set<string>();

  for (const contactDork of querySet.contactDorks) {
    const searchResponse = await executeDorkSearch(contactDork.query);

    for (const item of searchResponse.results) {
      if (seenUrls.has(item.link)) continue;

      const contact = parseLinkedInSnippet(item, companyName);
      if (contact) {
        seenUrls.add(item.link);
        // Override roleType if specifically targeted by the dork
        if (contactDork.roleType === "hiring_manager" && contact.roleType === "potential_referral") {
          contact.roleType = "hiring_manager";
        }
        discoveredContacts.push(contact);
      }
    }
  }

  return discoveredContacts;
}
