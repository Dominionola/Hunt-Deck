import type { ICountry, IState, ICity } from "country-state-city";

export interface GlobalLocationOption {
  label: string;
  group: string;
  type: "region" | "country" | "state" | "city";
}

const REGION_OPTIONS: GlobalLocationOption[] = [
  { label: "Worldwide", group: "Global & Remote", type: "region" },
  { label: "Remote", group: "Global & Remote", type: "region" },
  { label: "Africa", group: "Region", type: "region" },
  { label: "Europe", group: "Region", type: "region" },
  { label: "EMEA", group: "Region", type: "region" },
  { label: "North America", group: "Region", type: "region" },
  { label: "LATAM", group: "Region", type: "region" },
  { label: "APAC", group: "Region", type: "region" },
  { label: "Middle East", group: "Region", type: "region" },
];

const DEFAULT_OPTIONS: GlobalLocationOption[] = [
  { label: "Worldwide", group: "Global & Remote", type: "region" },
  { label: "Remote", group: "Global & Remote", type: "region" },
  { label: "Africa", group: "Region", type: "region" },
  { label: "Europe", group: "Region", type: "region" },
  { label: "North America", group: "Region", type: "region" },
  { label: "APAC", group: "Region", type: "region" },
  { label: "LATAM", group: "Region", type: "region" },
  { label: "United States", group: "Country", type: "country" },
  { label: "United Kingdom", group: "Country", type: "country" },
  { label: "Nigeria", group: "Country", type: "country" },
  { label: "Canada", group: "Country", type: "country" },
  { label: "India", group: "Country", type: "country" },
];

let cachedCountryNameByIso: Map<string, string> | null = null;
let cachedCountries: ICountry[] | null = null;
let cachedStates: IState[] | null = null;
let cachedCities: ICity[] | null = null;
let countryStateCity: typeof import("country-state-city") | undefined;

/**
 * Lazily imports country-state-city (which bundles the full global
 * country/state/city dataset) so Cloudflare Workers script startup does not
 * evaluate that heavy module before the first request.
 */
async function loadCountryStateCity() {
  if (!countryStateCity) {
    countryStateCity = await import("country-state-city");
  }
  return countryStateCity;
}

async function ensureCatalog() {
  if (!cachedCountries) {
    const { Country } = await loadCountryStateCity();
    cachedCountries = Country.getAllCountries();
    cachedCountryNameByIso = new Map(
      cachedCountries.map((c) => [c.isoCode.toUpperCase(), c.name])
    );
  }
  if (!cachedStates) {
    const { State } = await loadCountryStateCity();
    cachedStates = State.getAllStates();
  }
  if (!cachedCities) {
    const { City } = await loadCountryStateCity();
    cachedCities = City.getAllCities();
  }
  return {
    countries: cachedCountries,
    states: cachedStates,
    cities: cachedCities,
    countryNameByIso: cachedCountryNameByIso!,
  };
}

/** Searches all global regions, countries, states, and cities via country-state-city. */
export async function searchGlobalLocations(query: string, limit = 12): Promise<GlobalLocationOption[]> {
  const term = query.trim().toLowerCase();
  if (!term) {
    return DEFAULT_OPTIONS.slice(0, limit);
  }

  const { countries, states, cities, countryNameByIso } = await ensureCatalog();
  const seen = new Set<string>();
  const prefixMatches: GlobalLocationOption[] = [];
  const containsMatches: GlobalLocationOption[] = [];

  const pushUnique = (opt: GlobalLocationOption, isPrefix: boolean) => {
    const key = opt.label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (isPrefix) {
      prefixMatches.push(opt);
    } else {
      containsMatches.push(opt);
    }
  };

  for (const r of REGION_OPTIONS) {
    const lower = r.label.toLowerCase();
    if (lower.startsWith(term)) pushUnique(r, true);
    else if (lower.includes(term)) pushUnique(r, false);
  }

  for (const c of countries) {
    const lowerName = c.name.toLowerCase();
    const lowerIso = c.isoCode.toLowerCase();
    const isPrefix = lowerName.startsWith(term) || lowerIso === term;
    if (isPrefix || lowerName.includes(term)) {
      pushUnique({ label: c.name, group: "Country", type: "country" }, isPrefix);
    }
  }

  for (const s of states) {
    if (prefixMatches.length >= limit && containsMatches.length >= limit) break;
    const countryName = countryNameByIso.get(s.countryCode.toUpperCase()) ?? s.countryCode;
    const label = `${s.name}, ${countryName}`;
    const lowerState = s.name.toLowerCase();
    const lowerLabel = label.toLowerCase();
    const isPrefix = lowerState.startsWith(term);
    if (isPrefix || lowerLabel.includes(term)) {
      pushUnique({ label, group: "State / Province", type: "state" }, isPrefix);
    }
  }

  for (const city of cities) {
    if (prefixMatches.length >= limit && containsMatches.length >= limit) break;
    const lowerCity = city.name.toLowerCase();
    const countryName = countryNameByIso.get(city.countryCode.toUpperCase()) ?? city.countryCode;
    const label = `${city.name}, ${countryName}`;
    const isPrefix = lowerCity.startsWith(term);
    if (isPrefix || lowerCity.includes(term) || label.toLowerCase().includes(term)) {
      pushUnique({ label, group: "City", type: "city" }, isPrefix);
    }
  }

  return [...prefixMatches, ...containsMatches].slice(0, limit);
}
