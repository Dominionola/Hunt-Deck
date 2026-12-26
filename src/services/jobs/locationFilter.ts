const LOCATION_ALIASES: Record<string, string[]> = {
  "united states": ["united states", "usa", "u.s.", "(us)", "san francisco", "new york", "austin", "seattle", "boston"],
  us: ["united states", "usa", "u.s.", "(us)"],
  usa: ["united states", "usa", "u.s.", "(us)"],
  "united kingdom": ["united kingdom", "uk", "london", "manchester", "edinburgh"],
  uk: ["united kingdom", "uk", "london"],
  uae: ["uae", "united arab emirates", "dubai", "abu dhabi"],
  nigeria: ["nigeria", "lagos", "abuja", "port harcourt", "ibadan", "rivers state", "rivers", "isiokpo"],
  "port harcourt": ["port harcourt", "isiokpo", "rukpokwu", "choba", "diobu", "woji", "rivers state", "rivers", "nigeria"],
  "rivers state": ["rivers state", "rivers", "port harcourt", "isiokpo", "nigeria"],
  rivers: ["rivers", "rivers state", "port harcourt", "isiokpo", "nigeria"],
  isiokpo: ["isiokpo", "port harcourt", "rivers state", "rivers", "nigeria"],
  kenya: ["kenya", "nairobi", "mombasa"],
  "south africa": ["south africa", "cape town", "johannesburg"],
  ghana: ["ghana", "accra"],
  africa: ["africa", "nigeria", "lagos", "kenya", "nairobi", "south africa", "cape town", "ghana", "egypt", "rwanda"],
  europe: ["europe", "emea", "eu", "uk", "london", "berlin", "germany", "amsterdam", "paris", "france", "dublin", "spain", "lisbon", "poland"],
  emea: ["emea", "europe", "uk", "london", "berlin", "amsterdam", "paris", "africa", "nigeria", "kenya", "dubai"],
  apac: ["apac", "singapore", "australia", "sydney", "melbourne", "india", "bangalore", "japan", "tokyo"],
  latam: ["latam", "latin america", "brazil", "mexico", "argentina", "colombia"],
};

/** Expands a user-entered city, country, or region tag into matching search terms. */
export function expandLocationSearchTerms(tags: string[]): string[] {
  const expanded = new Set<string>();
  for (const raw of tags) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    expanded.add(cleaned);
    const lower = cleaned.toLowerCase();
    const aliases = LOCATION_ALIASES[lower];
    if (aliases) {
      for (const alias of aliases) {
        expanded.add(alias);
      }
    }
    // Also match the city portion if "City, Country" is selected (e.g., "Lagos, Nigeria" -> "Lagos")
    if (cleaned.includes(",")) {
      const city = cleaned.split(",")[0]?.trim();
      if (city && city.length >= 2) expanded.add(city);
    }
  }
  return [...expanded];
}

/** Checks if a location tag represents global/remote-anywhere matching. */
export function isGlobalRemoteLocationTag(tag: string): boolean {
  return /^(worldwide|anywhere|global|remote)$/i.test(tag.trim());
}
