// Scraped career pages often give only a town ("Isiokpo") with no city,
// state, or country, so location searches for the major city ("Port
// Harcourt"), state ("Rivers State"), or country ("Nigeria") miss the job.
// Append the canonical major-city / state / country suffix for known
// localities. Idempotent: locations already carrying the suffix are kept.

const LOCALITY_SUFFIXES: Array<{ terms: string[]; suffix: string }> = [
  {
    terms: ["isiokpo", "rukpokwu", "choba", "diobu", "woji", "elelenwo", "igwuruta", "omagwa"],
    suffix: "Port Harcourt, Rivers State, Nigeria",
  },
];

export function enrichLocation(location: string | null | undefined): string | null | undefined {
  if (!location) return location;
  const trimmed = location.trim();
  if (!trimmed) return location;
  const lower = trimmed.toLowerCase();
  for (const { terms, suffix } of LOCALITY_SUFFIXES) {
    if (!terms.some((term) => new RegExp(`\\b${term}\\b`).test(lower))) continue;
    if (lower.includes(suffix.split(",").pop()!.trim().toLowerCase())) return trimmed;
    return `${trimmed.replace(/,\s*$/, "")}, ${suffix}`;
  }
  return trimmed;
}
