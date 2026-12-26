/**
 * Duplicate detection for resume entries (projects / work roles).
 *
 * The Resume Hub "Add Role / Project" flow prepends entries unconditionally,
 * which let the same project (e.g. "Huntdeck" / "HuntDeck") be added twice.
 * These helpers normalize names/companies/titles so duplicates are caught
 * regardless of casing, spacing, or punctuation, and can also clean extracted
 * data defensively.
 */

export function normalizeEntryKey(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function findDuplicateProject(projects: Array<{ name?: string | null }>, name: string): boolean {
  const key = normalizeEntryKey(name);
  if (!key) return false;
  return projects.some((project) => normalizeEntryKey(project.name ?? "") === key);
}

export function findDuplicateExperience(
  experience: Array<{ company?: string | null; title?: string | null }>,
  company: string,
  title: string
): boolean {
  const companyKey = normalizeEntryKey(company);
  const titleKey = normalizeEntryKey(title);
  if (!companyKey || !titleKey) return false;
  return experience.some(
    (entry) => normalizeEntryKey(entry.company ?? "") === companyKey && normalizeEntryKey(entry.title ?? "") === titleKey
  );
}

/** Removes duplicate projects (normalized name), keeping the first occurrence. */
export function dedupeProjects<T extends { name?: string | null }>(projects: T[]): T[] {
  const seen = new Set<string>();
  return projects.filter((project) => {
    const key = normalizeEntryKey(project.name ?? "");
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Removes duplicate work roles (normalized company + title + start date), keeping the first occurrence. */
export function dedupeExperience<T extends { company?: string | null; title?: string | null; startDate?: string | null }>(
  experience: T[]
): T[] {
  const seen = new Set<string>();
  return experience.filter((entry) => {
    const key = [entry.company, entry.title, entry.startDate].map((part) => normalizeEntryKey(part ?? "")).join("|");
    if (key === "||") return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
