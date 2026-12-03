const regionDisplay = new Intl.DisplayNames(["en"], { type: "region" });

function toCountryName(code: string): string {
  const trimmed = code.trim();
  if (/^[a-z]{2}$/i.test(trimmed)) {
    try {
      return regionDisplay.of(trimmed.toUpperCase()) ?? trimmed.toUpperCase();
    } catch {
      return trimmed.toUpperCase();
    }
  }
  return trimmed;
}

/**
 * Formats raw location strings and multi-country ISO arrays (e.g. Jobgether's 40+ country codes)
 * into a concise, human-readable location label.
 */
export function formatCleanLocation(
  rawLocation?: string | null,
  countries?: string[] | null,
  regions?: string[] | null
): string | undefined {
  const cleanRaw = rawLocation?.trim();
  if (cleanRaw) {
    // Detect raw comma-separated ISO-2 codes like "ae, am, au, bd, ..."
    const parts = cleanRaw.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length > 3 && parts.every((p) => /^[a-z]{2}$/i.test(p))) {
      return formatCleanLocation(null, parts, regions);
    }
    if (parts.length <= 3 && parts.every((p) => /^[a-z]{2}$/i.test(p))) {
      return parts.map(toCountryName).join(", ");
    }
    return cleanRaw.slice(0, 140);
  }

  const cleanCountries = (countries ?? []).map((c) => c.trim()).filter(Boolean);
  if (cleanCountries.length === 0) {
    const cleanRegions = (regions ?? []).map((r) => r.trim()).filter(Boolean);
    return cleanRegions.length > 0 ? cleanRegions.slice(0, 3).join(", ") : undefined;
  }

  if (cleanCountries.length <= 3) {
    return cleanCountries.map(toCountryName).join(", ");
  }

  const cleanRegions = (regions ?? []).map((r) => r.trim()).filter(Boolean);
  if (cleanRegions.length > 0) {
    return `${cleanRegions.slice(0, 2).join(" & ")} (${cleanCountries.length} countries)`;
  }

  const firstTwo = cleanCountries.slice(0, 2).map(toCountryName).join(", ");
  return `${firstTwo} +${cleanCountries.length - 2} countries`;
}

/**
 * Deterministically extracts a concise 1-sentence description of what the employer does
 * from a job posting description, skipping role-requirement boilerplate.
 */
export function extractCompanyOneLiner(
  company: string,
  description?: string | null
): string | null {
  if (!description) return null;
  const clean = description.replace(/\s+/g, " ").trim();
  if (clean.length < 30) return null;

  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 220);

  const companyLower = company.trim().toLowerCase();
  const skipRegex = /^(we are looking|we're looking|the ideal candidate|responsibilities|requirements|qualifications|what you will|you will|apply now|salary|benefits)/i;

  const preferred = sentences.find((s) => {
    if (skipRegex.test(s)) return false;
    const lower = s.toLowerCase();
    return (
      (companyLower.length >= 2 && lower.includes(companyLower)) ||
      /\b(is a|builds|provides|helps|powers|platform|mission|leading|founded|startup)\b/i.test(s)
    );
  });

  if (!preferred) return null;
  return preferred.length > 150 ? `${preferred.slice(0, 147).trimEnd()}…` : preferred;
}

/** Detects whether an external job's applicationUrl points directly to a known ATS board. */
export function detectDirectAtsFromUrl(
  applicationUrl: string
): "GREENHOUSE" | "LEVER" | "ASHBY" | "WORKDAY" | "OTHER" {
  const lower = applicationUrl.toLowerCase();
  if (lower.includes("greenhouse.io")) return "GREENHOUSE";
  if (lower.includes("lever.co")) return "LEVER";
  if (lower.includes("ashbyhq.com")) return "ASHBY";
  if (lower.includes("myworkdayjobs.com")) return "WORKDAY";
  return "OTHER";
}
