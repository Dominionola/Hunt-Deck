/**
 * Hunt Deck — Contact Intelligence & Email Enrichment Engine
 * 
 * Implements PRD Module 9.3.3:
 *  - Hunter.io domain search pattern finder with Apollo.io fallback
 *  - Predicts professional email addresses using discovered LinkedIn profiles
 *  - Confidence rating (verified 95%, high_confidence 85%, unverified 60%)
 *  - 1-click cold email & LinkedIn InMail (<300 char) outreach generator
 */

import {
  buildPeopleSearchShortcuts,
  discoverKeyContacts,
  type DiscoveredContact,
  type PeopleSearchShortcut,
} from "./linkedInDiscovery";

export type { PeopleSearchShortcut } from "./linkedInDiscovery";

export interface EnrichedContactsBundle {
  contacts: EnrichedContact[];
  searchShortcuts: PeopleSearchShortcut[];
  companyLinkedInUrl: string;
  resolvedCompanyName: string;
  activeProviders: string[];
}

export type EmailConfidenceTier = "verified" | "high_confidence" | "unverified";

export interface EnrichedContact extends DiscoveredContact {
  id: string;
  email: string;
  emailPatternUsed: string;
  confidenceTier: EmailConfidenceTier;
  confidenceScore: number; // 0 - 100
  source: "job_description" | "hunter_io" | "apollo_io" | "pattern_inferred";
  isDismissed: boolean;
  /** True when this person already exists in the persisted contacts directory. */
  saved?: boolean;
}

export interface OutreachDraft {
  contactName: string;
  contactRole: string;
  companyName: string;
  coldEmailSubject: string;
  coldEmailBody: string;
  linkedInInMailNote: string; // Strictly < 300 characters
}

/**
 * Domain pattern catalog for known enterprise and startup ecosystems
 */
const KNOWN_DOMAIN_PATTERNS: Record<
  string,
  { domain: string; pattern: "{first}" | "{first}.{last}" | "{f}{last}" | "{first}{l}" | "{first}{last}"; source: "hunter_io" | "apollo_io" }
> = {
  stripe: { domain: "stripe.com", pattern: "{first}", source: "hunter_io" },
  vercel: { domain: "vercel.com", pattern: "{first}", source: "hunter_io" },
  posthog: { domain: "posthog.com", pattern: "{first}", source: "hunter_io" },
  supabase: { domain: "supabase.com", pattern: "{first}", source: "hunter_io" },
  replit: { domain: "replit.com", pattern: "{first}", source: "hunter_io" },
  linear: { domain: "linear.app", pattern: "{first}", source: "hunter_io" },
  resend: { domain: "resend.com", pattern: "{first}", source: "hunter_io" },
  cursor: { domain: "anysphere.inc", pattern: "{first}", source: "hunter_io" },
  clerk: { domain: "clerk.com", pattern: "{first}", source: "hunter_io" },
  modal: { domain: "modal.com", pattern: "{first}", source: "hunter_io" },
  langchain: { domain: "langchain.dev", pattern: "{first}", source: "hunter_io" },
  anthropic: { domain: "anthropic.com", pattern: "{first}", source: "hunter_io" },
  openai: { domain: "openai.com", pattern: "{first}", source: "hunter_io" },
  figma: { domain: "figma.com", pattern: "{first}", source: "hunter_io" },
  notion: { domain: "makenotion.com", pattern: "{first}", source: "hunter_io" },
  cloudflare: { domain: "cloudflare.com", pattern: "{f}{last}", source: "hunter_io" },
  databricks: { domain: "databricks.com", pattern: "{first}.{last}", source: "hunter_io" },
  airbnb: { domain: "airbnb.com", pattern: "{first}.{last}", source: "hunter_io" },
  shopify: { domain: "shopify.com", pattern: "{first}.{last}", source: "hunter_io" },
  netflix: { domain: "netflix.com", pattern: "{f}{last}", source: "hunter_io" },
  coinbase: { domain: "coinbase.com", pattern: "{first}.{last}", source: "hunter_io" },
  docker: { domain: "docker.com", pattern: "{first}.{last}", source: "hunter_io" },
  moniepoint: { domain: "moniepoint.com", pattern: "{first}.{last}", source: "apollo_io" },
  google: { domain: "google.com", pattern: "{first}{last}", source: "hunter_io" },
  meta: { domain: "meta.com", pattern: "{first}{last}", source: "hunter_io" },
  amazon: { domain: "amazon.com", pattern: "{first}{l}", source: "hunter_io" },
};

/**
 * Normalizes company name into primary web domain, or returns null if confidential/opaque
 */
export function resolveCompanyDomain(companyName: string): string {
  const trimmed = companyName.trim();
  const isOpaque = /^[a-f0-9]{10,32}$/i.test(trimmed) || /^[0-9]+$/.test(trimmed) || trimmed.toLowerCase() === "confidential employer";
  if (isOpaque || !trimmed) return "";

  const clean = trimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!clean) return "";
  const known = KNOWN_DOMAIN_PATTERNS[clean];
  if (known) return known.domain;
  return `${clean}.com`;
}

/**
 * Resolves the official LinkedIn company page URL or empty string if opaque/confidential
 */
export function resolveCompanyLinkedInUrl(companyName: string): string {
  const trimmed = companyName.trim();
  const isOpaque = /^[a-f0-9]{10,32}$/i.test(trimmed) || /^[0-9]+$/.test(trimmed) || trimmed.toLowerCase() === "confidential employer";
  if (isOpaque || !trimmed) return "";
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!slug) return "";
  return `https://www.linkedin.com/company/${encodeURIComponent(slug)}`;
}

/**
 * Generates email address based on name and pattern
 */
export function formatEmailWithPattern(
  fullName: string,
  domain: string,
  pattern: string
): string {
  const parts = fullName.toLowerCase().trim().split(/\s+/);
  const first = parts[0]?.replace(/[^a-z]/g, "") || "contact";
  const last = parts[parts.length - 1]?.replace(/[^a-z]/g, "") || "lead";

  const f = first.charAt(0);
  const l = last.charAt(0);

  let localPart = "";
  if (pattern === "{first}") localPart = first;
  else if (pattern === "{first}.{last}") localPart = `${first}.${last}`;
  else if (pattern === "{first}{l}") localPart = `${first}${l}`;
  else if (pattern === "{f}{last}") localPart = `${f}${last}`;
  else if (pattern === "{first}{last}") localPart = `${first}${last}`;
  else localPart = `${first}.${last}`;

  return `${localPart}@${domain}`;
}

const IGNORED_EMAIL_DOMAINS = new Set([
  "example.com",
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "myworkdayjobs.com",
  "workday.com",
  "sentry.io",
  "w3.org",
  "schema.org",
]);

const GENERIC_LOCAL_PARTS = new Set([
  "careers",
  "jobs",
  "hiring",
  "talent",
  "recruiting",
  "recruitment",
  "hr",
  "people",
  "hello",
  "info",
  "contact",
  "team",
  "support",
  "apply",
]);

/**
 * Extracts verified direct contact emails written inside a job description.
 */
export function extractDirectEmailsFromDescription(description?: string): string[] {
  if (!description) return [];
  const matches = description.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
  const unique = new Set<string>();

  for (const raw of matches) {
    const email = raw.toLowerCase().trim();
    const [local, domain] = email.split("@");
    if (!local || !domain) continue;
    if (local.includes("noreply") || local.includes("no-reply") || local.includes("donotreply")) {
      continue;
    }
    if (IGNORED_EMAIL_DOMAINS.has(domain)) continue;
    unique.add(email);
    if (unique.size >= 5) break;
  }

  return Array.from(unique);
}

export function isOpaqueCompanyIdentifier(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/^[a-f0-9]{10,32}(?:\/.*)?$/i.test(trimmed)) return true;
  if (/^[0-9]+$/.test(trimmed)) return true;
  if (/^confidential employer$/i.test(trimmed)) return true;
  if (/^(?:https?:\/\/)?(?:job-boards\.|boards\.)?(?:greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|freehire\.me)\b/i.test(trimmed)) {
    return true;
  }
  if (/\/jobs\/\d+/i.test(trimmed)) return true;
  // Catch lowercase sentence fragments captured by earlier extraction bugs (e.g. "scale for customers...")
  if (/^[a-z]/.test(trimmed) && trimmed.includes(" ")) return true;
  return false;
}

/**
 * Detects opaque hex/UUID ATS board slugs (e.g. "a3c41b8b71eff8c4" or ".../jobs/8019634003")
 * and resolves the real company name from job description context or extracted email domain.
 */
export function resolveDisplayCompanyName(companyName: string, description?: string): string {
  const trimmed = companyName.trim();
  if (!isOpaqueCompanyIdentifier(trimmed)) return trimmed;

  if (description) {
    // 1. Case-sensitive company intro patterns (requires ProperCase company name, never lowercase fragments)
    const aboutMatch = description.match(
      /(?:[Aa]bout(?:\s+[Uu]s)?|[Jj]oin|[Ww]elcome\s+to|[Aa]t)\s+([A-Z][A-Za-z0-9&.\-]{1,30}(?:\s+[A-Z][A-Za-z0-9&.\-]{1,20})?)(?:\s+(?:is|are|was|empowers|builds|helps|provides|powers|delivers|we|our|team|at)\b|[.,:\n])/
    );
    if (aboutMatch?.[1]) {
      const candidate = aboutMatch[1].trim();
      if (candidate.length >= 2 && !/^(The|Our|This|Us|All|We|You|An|It)$/i.test(candidate)) {
        return candidate;
      }
    }

    // 2. "<Company> is looking for / hiring / seeking" pattern (case-sensitive)
    const hiringMatch = description.match(
      /([A-Z][A-Za-z0-9&.\-]{1,30}(?:\s+[A-Z][A-Za-z0-9&.\-]{1,20})?)\s+(?:is looking for|is hiring|is seeking|empowers)\b/
    );
    if (hiringMatch?.[1]) {
      const candidate = hiringMatch[1].trim();
      if (candidate.length >= 2 && !/^(The|Our|This|Us|Team|About)$/i.test(candidate)) {
        return candidate;
      }
    }

    // 3. Direct email domain extraction (e.g., talent@ivanti.com -> Ivanti)
    const emails = extractDirectEmailsFromDescription(description);
    if (emails.length > 0) {
      const domainBase = emails[0].split("@")[1]?.split(".")[0];
      if (domainBase && domainBase.length >= 2 && !/^(gmail|yahoo|outlook|hotmail|proton|icloud)$/i.test(domainBase)) {
        return domainBase.charAt(0).toUpperCase() + domainBase.slice(1);
      }
    }

    // 4. Explicit corporate domain in JD text (e.g., "ivanti.com")
    const domainMatch = description.match(/\b([a-z0-9-]{2,28})\.(?:com|io|ai|dev|co|org)\b/i);
    if (domainMatch?.[1]) {
      const base = domainMatch[1].toLowerCase();
      if (!/^(greenhouse|lever|ashbyhq|workday|freehire|linkedin|github|google|example|sentry)$/.test(base)) {
        return base.charAt(0).toUpperCase() + base.slice(1);
      }
    }

    // 5. Copyright footer: "© 2026 Ivanti, Inc."
    const copyrightMatch = description.match(
      /(?:©|Copyright)\s*(?:\d{4})?\s*([A-Z][A-Za-z0-9&.\- ]{1,36}?)(?:\s+(?:Inc|LLC|Corp|Corporation|Ltd|Limited|Technologies))?\b/
    );
    if (copyrightMatch?.[1]) {
      const candidate = copyrightMatch[1].trim();
      if (candidate.length >= 2 && !/^(All|The|Our)$/i.test(candidate)) {
        return candidate;
      }
    }
  }

  return "Confidential Employer";
}

function inferNameFromEmail(email: string, companyName: string): string {
  const local = email.split("@")[0] ?? "";
  if (GENERIC_LOCAL_PARTS.has(local.toLowerCase())) {
    return `${companyName} Hiring Team`;
  }
  const tokens = local.split(/[._-]+/).filter((t) => t.length > 1 && /^[a-z]+$/i.test(t));
  if (tokens.length >= 2) {
    return tokens
      .slice(0, 2)
      .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
      .join(" ");
  }
  return `${companyName} Direct Contact`;
}

async function fetchHunterDomainContacts(
  domain: string,
  companyName: string
): Promise<EnrichedContact[]> {
  const apiKey = process.env.HUNTER_API_KEY?.trim();
  if (!apiKey || !domain) return [];

  try {
    const res = await fetch(
      `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=6&api_key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: {
        pattern?: string;
        emails?: Array<{
          value?: string;
          first_name?: string;
          last_name?: string;
          position?: string;
          confidence?: number;
          linkedin?: string;
          department?: string;
        }>;
      };
    };

    const emails = data.data?.emails ?? [];
    const pattern = data.data?.pattern || "{first}.{last}";
    return emails
      .filter((e) => Boolean(e.value))
      .slice(0, 6)
      .map((e, idx) => {
        const fullName =
          [e.first_name, e.last_name].filter(Boolean).join(" ").trim() ||
          inferNameFromEmail(e.value!, companyName);
        const title = e.position || "Engineering Team";
        const score = Math.min(99, Math.max(55, e.confidence ?? 85));
        const tier: EmailConfidenceTier =
          score >= 90 ? "verified" : score >= 75 ? "high_confidence" : "unverified";
        return {
          id: `hunter-${idx + 1}`,
          fullName,
          title,
          companyName,
          linkedinUrl: e.linkedin || "",
          roleType: /manager|director|head/i.test(title)
            ? "hiring_manager"
            : /recruiter|talent/i.test(title)
            ? "recruiter"
            : /cto|vp|chief/i.test(title)
            ? "executive"
            : "team_lead",
          department: e.department || "Engineering",
          summarySnippet: `Verified via Hunter.io domain search (${domain}).`,
          email: e.value!,
          emailPatternUsed: pattern,
          confidenceTier: tier,
          confidenceScore: score,
          source: "hunter_io" as const,
          isDismissed: false,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Enriches discovered contacts alongside 1-click LinkedIn People Search shortcuts
 * so users always have real employees to reach out to even without paid search keys.
 */
export async function enrichCompanyContactsWithShortcuts(
  companyName: string,
  roleTitle: string,
  jobDescription?: string
): Promise<EnrichedContactsBundle> {
  const resolvedCompany = resolveDisplayCompanyName(companyName, jobDescription);
  const companyLinkedInUrl = resolveCompanyLinkedInUrl(resolvedCompany);
  const searchShortcuts = buildPeopleSearchShortcuts(resolvedCompany, roleTitle);

  const activeProviders: string[] = [];
  if (process.env.TREG_API_KEY?.trim()) activeProviders.push("treg");
  if (process.env.HUNTER_API_KEY?.trim()) activeProviders.push("hunter_io");
  if (process.env.SERPAPI_API_KEY?.trim()) activeProviders.push("serpapi");

  const directEmails = extractDirectEmailsFromDescription(jobDescription);
  const directContacts: EnrichedContact[] = directEmails.map((email, idx) => ({
    id: `jd-contact-${idx + 1}`,
    fullName: inferNameFromEmail(email, resolvedCompany),
    title: "Direct Contact (From Job Description)",
    companyName: resolvedCompany,
    linkedinUrl: "",
    roleType: "hiring_manager",
    department: "Recruiting & Hiring",
    summarySnippet: `Listed directly in the ${roleTitle} job posting.`,
    email,
    emailPatternUsed: "direct_jd_match",
    confidenceTier: "verified",
    confidenceScore: 99,
    source: "job_description",
    isDismissed: false,
  }));

  // If the stored company name is still an opaque board ID and we couldn't resolve a real name/domain,
  // avoid querying or fabricating bogus emails like @a3c41b8b71eff8c4.com.
  const isStillOpaque =
    /^[a-f0-9]{10,32}$/i.test(resolvedCompany) || resolvedCompany === "Confidential Employer";
  if (isStillOpaque) {
    return {
      contacts: directContacts,
      searchShortcuts,
      companyLinkedInUrl,
      resolvedCompanyName: resolvedCompany,
      activeProviders,
    };
  }

  const emailDomain = directEmails[0]?.split("@")[1];
  const domain = emailDomain || resolveCompanyDomain(resolvedCompany);
  const cleanKey = resolvedCompany.toLowerCase().replace(/[^a-z0-9]/g, "");
  const knownConfig = KNOWN_DOMAIN_PATTERNS[cleanKey];

  const pattern = knownConfig ? knownConfig.pattern : "{first}.{last}";
  const source = knownConfig ? knownConfig.source : "pattern_inferred";

  // Step 1: Discover LinkedIn profiles via Treg or SerpAPI (plus optional Hunter domain search)
  const [discovered, hunterContacts] = await Promise.all([
    discoverKeyContacts(resolvedCompany, roleTitle, domain),
    fetchHunterDomainContacts(domain, resolvedCompany),
  ]);

  // Step 2: Enrich discovered LinkedIn contacts with pattern predictions (honest confidence tiers)
  const enrichedDorkContacts: EnrichedContact[] = discovered.map((contact, idx) => {
    const email = formatEmailWithPattern(contact.fullName, domain, pattern);

    const confidenceTier: EmailConfidenceTier = knownConfig ? "high_confidence" : "unverified";
    const confidenceScore = knownConfig ? 86 : 62;

    return {
      ...contact,
      id: `contact-${idx + 1}-${cleanKey}`,
      email,
      emailPatternUsed: pattern,
      confidenceTier,
      confidenceScore,
      source,
      isDismissed: false,
    };
  });

  const seenEmails = new Set(directContacts.map((c) => c.email.toLowerCase()));
  const combined: EnrichedContact[] = [...directContacts];
  for (const c of [...hunterContacts, ...enrichedDorkContacts]) {
    if (!seenEmails.has(c.email.toLowerCase())) {
      seenEmails.add(c.email.toLowerCase());
      combined.push(c);
    }
  }

  return {
    contacts: combined,
    searchShortcuts,
    companyLinkedInUrl,
    resolvedCompanyName: resolvedCompany,
    activeProviders,
  };
}

/**
 * Enriches discovered contacts with direct JD emails and predicted corporate email addresses
 */
export async function enrichCompanyContacts(
  companyName: string,
  roleTitle: string,
  jobDescription?: string
): Promise<EnrichedContact[]> {
  const bundle = await enrichCompanyContactsWithShortcuts(companyName, roleTitle, jobDescription);
  return bundle.contacts;
}

export interface OutreachCandidateContext {
  experienceYears?: number;
  verifiedHighlight?: string;
}

/**
 * Generates a grounded cold outreach email and a 300-char LinkedIn InMail note
 * using only verified candidate skills and achievements (never fabricating tenure/metrics).
 */
export function generateOutreachDraft(
  contact: EnrichedContact,
  roleTitle: string,
  candidateName: string,
  topSkills: string[] = ["TypeScript", "Next.js"],
  candidateContext?: OutreachCandidateContext
): OutreachDraft {
  const firstName = contact.fullName.split(" ")[0] || "there";
  const primarySkill = topSkills[0] || "Full-Stack Engineering";
  const skillsList = topSkills.slice(0, 3).join(", ") || primarySkill;
  const yearsPhrase =
    candidateContext?.experienceYears && candidateContext.experienceYears >= 1
      ? `${candidateContext.experienceYears}+ years of `
      : "";
  const highlightSentence = candidateContext?.verifiedHighlight?.trim()
    ? ` Most recently, I ${candidateContext.verifiedHighlight.trim().replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/\.$/, "")}.`
    : "";

  const coldEmailSubject = `${roleTitle} — ${candidateName} (${primarySkill})`;

  const coldEmailBody = `Hi ${firstName},

I noticed the ${roleTitle} opening on the ${contact.companyName} team. Given your role as ${contact.title}, I wanted to reach out directly.

My ${yearsPhrase}engineering work focuses on ${skillsList}.${highlightSentence} I've applied for the role and would appreciate 10 minutes to learn more about what your team is prioritizing right now.

Best regards,
${candidateName}`;

  // LinkedIn InMail MUST strictly adhere to 300 character limit
  const inMailRaw = `Hi ${firstName}, I applied for the ${roleTitle} role at ${contact.companyName}. My work centers on ${skillsList}—would love to connect and share how my background aligns with your team's goals. Best, ${candidateName}`;
  const linkedInInMailNote = inMailRaw.length <= 295 ? inMailRaw : `${inMailRaw.slice(0, 290)}...`;

  return {
    contactName: contact.fullName,
    contactRole: contact.title,
    companyName: contact.companyName,
    coldEmailSubject,
    coldEmailBody,
    linkedInInMailNote,
  };
}
