import { z } from "zod";
import { decodeHtmlEntities } from "@/services/jobs/externalJobExtractor";
import { plainJobText } from "./publicBoard";
import { toDate } from "./portfolioBoardsCommon";
import type { RawIngestedJob } from "./types";

/**
 * Zoho Recruit career-site ingestion (e.g. `nomba.zohorecruit.com`).
 *
 * Reverse-engineered 2026-12-25 via browser capture: the Lyte-rendered
 * Zoho career site embeds its full posting list server-side as
 * entity-encoded JSON in `<input id="moduleMeta" value="[... ]">`.
 * Entries carry Posting_Title, Job_Description, Job_Requirement, City,
 * State, Country, Job_Type, Date_Opened, Remote_Job, Publish, and id.
 * Detail pages live at /jobs/Careers/{id}/{slug}.
 */

const zohoJobSchema = z
  .object({
    id: z.union([z.string(), z.number()]),
    Posting_Title: z.string().min(1).max(300),
    Job_Description: z.string().max(100000).nullish(),
    Job_Requirement: z.string().max(100000).nullish(),
    City: z.string().max(200).nullish(),
    State: z.string().max(200).nullish(),
    Country: z.string().max(200).nullish(),
    Job_Type: z.string().max(100).nullish(),
    Date_Opened: z.union([z.number(), z.string()]).nullish(),
    Remote_Job: z.boolean().nullish(),
    Publish: z.boolean().nullish(),
  })
  .passthrough();

function collectZohoJobs(node: unknown, out: unknown[]): void {
  if (Array.isArray(node)) {
    for (const entry of node) collectZohoJobs(entry, out);
    return;
  }
  if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    if (typeof record.Posting_Title === "string" && "id" in record) out.push(record);
    for (const value of Object.values(record)) collectZohoJobs(value, out);
  }
}

function hiddenInputValue(html: string, id: string): string | null {
  const idAt = html.search(new RegExp(`id\\s*=\\s*["']${id}["']`, "i"));
  if (idAt < 0) return null;
  const tagStart = html.lastIndexOf("<", idAt);
  const tag = html.slice(tagStart < 0 ? idAt : tagStart);
  // Descriptions may contain raw quotes, so capture up to the closing
  // `" id="..."` terminator rather than the first raw quote.
  const match = tag.match(new RegExp(`\\bvalue\\s*=\\s*"([\\s\\S]*?)"\\s+id\\s*=\\s*["']${id}["']`, "i"))
    ?? tag.match(/\bvalue\s*=\s*"([^"]*)"/i);
  return match?.[1] ?? null;
}

/** Extracts Zoho postings embedded in a career-site page's HTML. */
export function extractZohoJobs(html: string): unknown[] {
  // Zoho emits hidden inputs with entity-encoded JSON values (quotes as
  // &#34;), `value` BEFORE `id`: #jobs carries the postings themselves,
  // #moduleMeta only describes the module shape.
  const rawValue = hiddenInputValue(html, "jobs") ?? hiddenInputValue(html, "moduleMeta");
  if (!rawValue) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeHtmlEntities(rawValue));
  } catch {
    return [];
  }
  const found: unknown[] = [];
  collectZohoJobs(parsed, found);
  return found;
}

function zohoSlug(title: string): string {
  return title
    .replace(/[^\w\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10)
    .join("-")
    .slice(0, 80) || "job";
}

/** Maps one Zoho posting to a `RawIngestedJob`, or `null` if unusable/unpublished. */
export function normalizeZohoJob(entry: unknown, origin: string, company: string): RawIngestedJob | null {
  const parsed = zohoJobSchema.safeParse(entry);
  if (!parsed.success) return null;
  const job = parsed.data;
  // Note: entries embedded in the public #jobs input are career-site
  // listings by definition; Zoho's Publish flag stays false on some
  // publicly listed roles, so it is not used as a filter.

  const title = plainJobText(job.Posting_Title).trim();
  if (!title) return null;
  const description = [job.Job_Description, job.Job_Requirement ? `Requirements:\n${job.Job_Requirement}` : null]
    .filter(Boolean)
    .map((part) => plainJobText(part!))
    .join("\n\n")
    .slice(0, 50000);
  if (!description) return null;

  const location = [job.City, job.State, job.Country]
    .map((v) => (typeof v === "string" ? plainJobText(v).trim() : ""))
    .filter(Boolean)
    .join(", ") || undefined;

  return {
    title,
    company: company.slice(0, 200),
    description,
    location,
    remoteType: job.Remote_Job === true ? "REMOTE_ONLY" : "ANY",
    atsPlatform: "OTHER",
    applicationUrl: `${origin}/jobs/Careers/${job.id}/${zohoSlug(title)}?source=CareerSite`,
    externalJobId: String(job.id),
    postedAt: toDate(job.Date_Opened),
    sourceUrl: `${origin}/jobs/Careers`,
  };
}

/** Normalizes every Zoho posting embedded in a career-site page. */
export function extractZohoPostingJobs(html: string, origin: string, company: string): RawIngestedJob[] {
  const jobs: RawIngestedJob[] = [];
  const seen = new Set<string>();
  for (const entry of extractZohoJobs(html)) {
    const job = normalizeZohoJob(entry, origin, company);
    if (!job || !job.externalJobId || seen.has(job.externalJobId)) continue;
    seen.add(job.externalJobId);
    jobs.push(job);
  }
  return jobs;
}
