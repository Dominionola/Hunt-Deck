import { createHash } from "node:crypto";
import { z } from "zod";
import { getOrSetCached } from "@/lib/cache";
import type { RegionScope } from "@/lib/validations/job";

export interface DetectedLocation {
  city: string;
  country: string;
  countryCode: string;
  label: string;
  searchTerm: string;
  regionScope: RegionScope;
  source: "edge" | "ip" | "timezone" | "default";
}

const ipWhoResponseSchema = z.object({
  success: z.boolean(),
  city: z.string().trim().max(100).optional(),
  country: z.string().trim().max(100).optional(),
  country_code: z.string().trim().max(8).optional(),
});

const COUNTRY_TO_REGION: Record<string, RegionScope> = {
  US: "US",
  CA: "US",
  GB: "EMEA",
  UK: "EMEA",
  NG: "EMEA",
  KE: "EMEA",
  GH: "EMEA",
  ZA: "EMEA",
  EG: "EMEA",
  RW: "EMEA",
  DE: "EMEA",
  FR: "EMEA",
  NL: "EMEA",
  ES: "EMEA",
  PT: "EMEA",
  IE: "EMEA",
  PL: "EMEA",
  SE: "EMEA",
  AE: "EMEA",
};

const COUNTRY_NAME_BY_CODE: Record<string, string> = {
  NG: "Nigeria",
  US: "United States",
  GB: "United Kingdom",
  KE: "Kenya",
  GH: "Ghana",
  ZA: "South Africa",
  CA: "Canada",
  DE: "Germany",
  FR: "France",
  NL: "Netherlands",
  AE: "UAE",
  SG: "Singapore",
  IN: "India",
  AU: "Australia",
};

const TIMEZONE_LOCATIONS: Record<
  string,
  { city: string; country: string; countryCode: string }
> = {
  "Africa/Lagos": { city: "Lagos", country: "Nigeria", countryCode: "NG" },
  "Africa/Nairobi": { city: "Nairobi", country: "Kenya", countryCode: "KE" },
  "Africa/Accra": { city: "Accra", country: "Ghana", countryCode: "GH" },
  "Africa/Johannesburg": { city: "Johannesburg", country: "South Africa", countryCode: "ZA" },
  "Africa/Cairo": { city: "Cairo", country: "Egypt", countryCode: "EG" },
  "Europe/London": { city: "London", country: "United Kingdom", countryCode: "GB" },
  "Europe/Berlin": { city: "Berlin", country: "Germany", countryCode: "DE" },
  "Europe/Paris": { city: "Paris", country: "France", countryCode: "FR" },
  "Europe/Amsterdam": { city: "Amsterdam", country: "Netherlands", countryCode: "NL" },
  "America/New_York": { city: "New York", country: "United States", countryCode: "US" },
  "America/Chicago": { city: "Chicago", country: "United States", countryCode: "US" },
  "America/Los_Angeles": { city: "San Francisco", country: "United States", countryCode: "US" },
  "America/Toronto": { city: "Toronto", country: "Canada", countryCode: "CA" },
  "Asia/Dubai": { city: "Dubai", country: "UAE", countryCode: "AE" },
  "Asia/Singapore": { city: "Singapore", country: "Singapore", countryCode: "SG" },
  "Asia/Kolkata": { city: "Bengaluru", country: "India", countryCode: "IN" },
  "Australia/Sydney": { city: "Sydney", country: "Australia", countryCode: "AU" },
};

export function regionScopeForCountry(countryCode?: string | null): RegionScope {
  const code = countryCode?.trim().toUpperCase();
  if (!code) return "WORLDWIDE";
  return COUNTRY_TO_REGION[code] ?? "WORLDWIDE";
}

export function isPublicIpAddress(ip: string): boolean {
  const clean = ip.trim();
  if (!clean || clean.length > 64) return false;
  if (
    clean === "::1" ||
    clean === "127.0.0.1" ||
    clean.startsWith("10.") ||
    clean.startsWith("192.168.") ||
    clean.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(clean) ||
    clean.startsWith("fc") ||
    clean.startsWith("fd") ||
    clean.startsWith("fe80:")
  ) {
    return false;
  }
  return /^[0-9a-fA-F:.]+$/.test(clean);
}

export function extractClientIp(headers: Headers): string | null {
  const candidates = [
    headers.get("cf-connecting-ip"),
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",")[0],
  ];

  for (const candidate of candidates) {
    if (candidate && isPublicIpAddress(candidate)) {
      return candidate.trim();
    }
  }
  return null;
}

function buildLocation(
  params: {
    city: string;
    country: string;
    countryCode: string;
    source: DetectedLocation["source"];
  }
): DetectedLocation {
  const city = params.city.trim();
  const country = params.country.trim();
  const countryCode = params.countryCode.trim().toUpperCase();
  const label = city && country ? `${city}, ${country}` : city || country || "Global";
  return {
    city,
    country,
    countryCode,
    label,
    searchTerm: city || country,
    regionScope: regionScopeForCountry(countryCode),
    source: params.source,
  };
}

export function resolveLocationFromTimezone(tz?: string | null): DetectedLocation | null {
  const cleanTz = tz?.trim();
  if (!cleanTz) return null;
  const known = TIMEZONE_LOCATIONS[cleanTz];
  if (known) {
    return buildLocation({ ...known, source: "timezone" });
  }
  if (cleanTz.startsWith("Africa/")) {
    return buildLocation({ city: "Lagos", country: "Nigeria", countryCode: "NG", source: "timezone" });
  }
  if (cleanTz.startsWith("Europe/")) {
    const city = cleanTz.split("/")[1]?.replace(/_/g, " ") || "London";
    return buildLocation({ city, country: "Europe", countryCode: "GB", source: "timezone" });
  }
  if (cleanTz.startsWith("America/")) {
    const city = cleanTz.split("/")[1]?.replace(/_/g, " ") || "New York";
    return buildLocation({ city, country: "United States", countryCode: "US", source: "timezone" });
  }
  return null;
}

/**
 * Resolves the visitor's city & region scope using:
 * 1) Edge proxy geo headers (Cloudflare / Vercel)
 * 2) Public IP geolocation lookup (cached by hashed IP, 1.5s timeout)
 * 3) Client IANA timezone hint (for local dev or privacy proxies)
 * 4) Default fallback (Lagos, Nigeria)
 */
export async function resolveVisitorLocation(
  request: Request,
  timezoneHint?: string | null,
  fetcher: typeof fetch = fetch
): Promise<DetectedLocation> {
  const headers = request.headers;

  // 1. Edge / CDN Geo Headers (zero latency)
  const edgeCountry = (
    headers.get("cf-ipcountry") ||
    headers.get("x-vercel-ip-country") ||
    ""
  )
    .trim()
    .toUpperCase();
  const edgeCity = (
    headers.get("cf-ipcity") ||
    headers.get("x-vercel-ip-city") ||
    ""
  ).trim();

  if (edgeCountry && edgeCountry !== "XX" && edgeCountry !== "T1") {
    const countryName = COUNTRY_NAME_BY_CODE[edgeCountry] ?? edgeCountry;
    return buildLocation({
      city: edgeCity || (edgeCountry === "NG" ? "Lagos" : ""),
      country: countryName,
      countryCode: edgeCountry,
      source: "edge",
    });
  }

  // 2. Public IP Lookup (when running outside Cloudflare/Vercel with a real client IP)
  const clientIp = extractClientIp(headers);
  if (clientIp) {
    const ipHash = createHash("sha256").update(clientIp).digest("hex").slice(0, 24);
    try {
      const { data } = await getOrSetCached<DetectedLocation | null>(
        "visitor-geo-ip",
        { ipHash },
        3600,
        async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1500);
          try {
            const res = await fetcher(`https://ipwho.is/${encodeURIComponent(clientIp)}`, {
              signal: controller.signal,
              redirect: "error",
            });
            if (!res.ok) return null;
            const json = ipWhoResponseSchema.safeParse(await res.json());
            if (!json.success || !json.data.success || !json.data.country_code) {
              return null;
            }
            return buildLocation({
              city: json.data.city ?? "",
              country: json.data.country ?? json.data.country_code,
              countryCode: json.data.country_code,
              source: "ip",
            });
          } finally {
            clearTimeout(timer);
          }
        }
      );
      if (data) return data;
    } catch {
      // Fail open to timezone / default fallback
    }
  }

  // 3. Timezone Hint
  const fromTz = resolveLocationFromTimezone(timezoneHint);
  if (fromTz) return fromTz;

  // 4. Default
  return buildLocation({
    city: "Lagos",
    country: "Nigeria",
    countryCode: "NG",
    source: "default",
  });
}
