import type { ContactSource, CompanyContact } from "@prisma/client";
import { db } from "@/lib/db";
import type { EnrichedContact } from "./contactIntelligenceService";

/**
 * Persisted hiring-contacts directory.
 *
 * Every enrichment run used to recompute contacts from scratch and throw
 * them away. Discovered people are now upserted into `company_contacts`
 * (dedupe: companyName+fullName+title) so the directory compounds across
 * users and jobs, and saved contacts are merged back into enrichment
 * responses even when live providers return nothing new.
 */

type DirectoryRow = {
  companyName: string;
  fullName: string;
  title: string;
  email: string | null;
  emailConfidence: number | null;
  linkedinUrl: string | null;
  department: string | null;
  source: ContactSource;
  verified: boolean;
};

const SOURCE_TO_DIRECTORY: Record<EnrichedContact["source"], ContactSource> = {
  job_description: "DIRECT",
  hunter_io: "HUNTER",
  apollo_io: "APOLLO",
  pattern_inferred: "LINKEDIN",
};

const SOURCE_FROM_DIRECTORY: Record<ContactSource, EnrichedContact["source"]> = {
  DIRECT: "job_description",
  HUNTER: "hunter_io",
  APOLLO: "apollo_io",
  LINKEDIN: "pattern_inferred",
};

export function toDirectoryRow(contact: EnrichedContact, companyName: string): DirectoryRow | null {
  const fullName = contact.fullName?.trim();
  const title = contact.title?.trim();
  if (!fullName || !title || fullName.toLowerCase() === "talent team") return null;
  const email = contact.email && contact.email !== "Not provided" ? contact.email.trim().toLowerCase() : null;
  return {
    companyName: companyName.trim(),
    fullName,
    title,
    email,
    emailConfidence: email ? contact.confidenceScore ?? null : null,
    linkedinUrl: contact.linkedinUrl?.trim() || null,
    department: contact.department?.trim() || null,
    source: SOURCE_TO_DIRECTORY[contact.source] ?? "LINKEDIN",
    // Only emails printed in the posting itself count as verified.
    verified: contact.source === "job_description" && contact.confidenceTier === "verified",
  };
}

export function directoryRowToEnriched(row: CompanyContact): EnrichedContact {
  return {
    id: `saved-${row.id}`,
    fullName: row.fullName,
    title: row.title,
    companyName: row.companyName,
    linkedinUrl: row.linkedinUrl ?? "",
    roleType: /recruiter|talent/i.test(row.title)
      ? "recruiter"
      : /manager|director|head|chief|vp|president/i.test(row.title)
        ? "hiring_manager"
        : /executive/i.test(row.title)
          ? "executive"
          : "team_lead",
    department: row.department ?? "",
    summarySnippet: "Saved hiring contact",
    email: row.email ?? "Not provided",
    emailPatternUsed: row.source === "DIRECT" ? "direct_jd_match" : "saved_directory",
    confidenceTier: row.verified ? "verified" : (row.emailConfidence ?? 0) >= 80 ? "high_confidence" : "unverified",
    confidenceScore: row.emailConfidence ?? 0,
    source: SOURCE_FROM_DIRECTORY[row.source],
    isDismissed: false,
    saved: true,
  };
}

/** Upserts discovered contacts, keeping the highest-confidence email per person. */
export async function persistContacts(contacts: EnrichedContact[], companyName: string): Promise<number> {
  let saved = 0;
  for (const contact of contacts) {
    const row = toDirectoryRow(contact, companyName);
    if (!row) continue;
    const key = { companyName_fullName_title: { companyName: row.companyName, fullName: row.fullName, title: row.title } };
    const existing = await db.companyContact.findUnique({ where: key, select: { email: true, emailConfidence: true, verified: true } });
    const keepExistingEmail = Boolean(
      existing?.email && (!row.email || (existing.emailConfidence ?? 0) >= (row.emailConfidence ?? 0))
    );
    const data: DirectoryRow = {
      ...row,
      email: keepExistingEmail ? existing!.email : row.email,
      emailConfidence: keepExistingEmail ? existing!.emailConfidence : row.emailConfidence,
      verified: existing?.verified || row.verified,
    };
    await db.companyContact.upsert({ where: key, create: data, update: data });
    saved++;
  }
  return saved;
}

export async function listSavedContacts(companyName: string, take = 50): Promise<EnrichedContact[]> {
  const rows = await db.companyContact.findMany({
    where: { companyName: { equals: companyName.trim(), mode: "insensitive" } },
    orderBy: [{ verified: "desc" }, { emailConfidence: "desc" }, { createdAt: "asc" }],
    take,
  });
  return rows.map(directoryRowToEnriched);
}

function contactKey(c: EnrichedContact): string {
  return `${c.fullName.trim().toLowerCase()}|${c.title.trim().toLowerCase()}`;
}

/** Merges saved directory contacts into a fresh enrichment result (fresh wins, saved flag carried). */
export function mergeContacts(saved: EnrichedContact[], fresh: EnrichedContact[]): EnrichedContact[] {
  const savedKeys = new Set(saved.map(contactKey));
  const merged = fresh.map((c) => (savedKeys.has(contactKey(c)) ? { ...c, saved: true } : c));
  const freshKeys = new Set(fresh.map(contactKey));
  for (const s of saved) {
    if (!freshKeys.has(contactKey(s))) merged.push(s);
  }
  return merged;
}
