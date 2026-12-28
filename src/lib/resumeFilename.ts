/**
 * Download filename builder for exported resumes.
 *
 * Tailored resumes include the target company (and role) so candidates applying to
 * several companies never mix up downloaded PDFs/DOCX files.
 */

export function slugifyFilenamePart(value: string | null | undefined, maxLength = 60): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

export interface ResumeDownloadNameInput {
  fullName?: string | null;
  company?: string | null;
  roleTitle?: string | null;
  /** Trailing label, e.g. "ats-resume" (tailored) or "resume" (master). */
  suffix?: string;
  extension: string;
}

const EXTENSION_ALIASES: Record<string, string> = {
  text: "txt",
  markdown: "md",
};

export function normalizeResumeExtension(extension: string): string {
  const cleaned = extension.trim().replace(/^\.+/, "").toLowerCase();
  return EXTENSION_ALIASES[cleaned] ?? (cleaned || "pdf");
}

/** Filename without extension, e.g. `dominion-samuel-acme-marketing-manager-ats-resume`. */
export function buildResumeDownloadBase({
  fullName,
  company,
  roleTitle,
  suffix = "ats-resume",
}: Omit<ResumeDownloadNameInput, "extension">): string {
  const name = slugifyFilenamePart(fullName) || "candidate";
  const companySlug = slugifyFilenamePart(company, 40);
  const roleSlug = slugifyFilenamePart(roleTitle, 48);
  const suffixSlug = slugifyFilenamePart(suffix, 30);
  return [name, companySlug, roleSlug, suffixSlug].filter(Boolean).join("-");
}

/** Full download filename including extension. Company/role are omitted when absent. */
export function buildResumeDownloadName({
  extension,
  ...rest
}: ResumeDownloadNameInput): string {
  return `${buildResumeDownloadBase(rest)}.${normalizeResumeExtension(extension)}`;
}
