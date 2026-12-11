import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

import {
  discoverAndScrapeCareerPages,
  ROTATING_DISCOVERY_LOCATIONS,
} from "../src/services/jobs/careerDiscoveryService";

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return undefined;
}

async function main() {
  const locationArg = parseArg("--location");
  const maxSites = Number(parseArg("--max-sites") ?? "4");
  const locations = locationArg ? [locationArg] : [...ROTATING_DISCOVERY_LOCATIONS.slice(0, 3)];

  for (const loc of locations) {
    const res = await discoverAndScrapeCareerPages({
      location: loc,
      maxSites: Number.isFinite(maxSites) ? maxSites : 4,
      autoSchedule: true,
    });
    console.log(
      JSON.stringify({
        event: "career_page_discovery",
        location: res.location,
        candidatesFound: res.candidatesFound,
        probed: res.probed,
        saved: res.saved,
        embedded: res.embedded,
        sites: res.sites,
      })
    );
  }
}

main().catch((err) => {
  console.error("Career discovery failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
