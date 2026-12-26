import assert from "node:assert/strict";
import test from "node:test";
import {
  discoverAndScrapeCareerPages,
  inferCountryFromLocation,
  isAggregatorOrSocialHost,
  resolveCareerUrlFromWebsite,
} from "../../src/services/jobs/careerDiscoveryService";

test("isAggregatorOrSocialHost blocks middlemen job boards and allows direct company domains", () => {
  assert.equal(isAggregatorOrSocialHost("https://ng.indeed.com/viewjob?jk=123"), true);
  assert.equal(isAggregatorOrSocialHost("https://www.jobberman.com/listings"), true);
  assert.equal(isAggregatorOrSocialHost("https://www.myjobmag.com/jobs"), true);
  assert.equal(isAggregatorOrSocialHost("https://walkreach.com.ng/careers.html"), false);
  assert.equal(isAggregatorOrSocialHost("https://www.wigweuniversity.edu.ng/careers/"), false);
});

test("inferCountryFromLocation maps regional cities cleanly", () => {
  assert.deepEqual(inferCountryFromLocation("Lagos, Nigeria"), { code: "ng", tldHint: ".ng" });
  assert.deepEqual(inferCountryFromLocation("Abuja"), { code: "ng", tldHint: ".ng" });
  assert.deepEqual(inferCountryFromLocation("London, UK"), { code: "gb", tldHint: ".uk" });
  assert.equal(inferCountryFromLocation("Worldwide Remote"), null);
});

test("resolveCareerUrlFromWebsite follows homepage Careers link", async () => {
  const resolved = await resolveCareerUrlFromWebsite("https://newstartup.ng/", async (target) => ({
    html: `
      <html>
        <body>
          <nav>
            <a href="/about">About</a>
            <a href="/careers.html">Careers</a>
          </nav>
        </body>
      </html>
    `,
    finalUrl: target,
  }));
  assert.equal(resolved, "https://newstartup.ng/careers.html");
});

test("discoverAndScrapeCareerPages finds new employers, skips already-known hosts, and persists roles", async () => {
  const persistedTitles: string[] = [];
  const scheduledUrls: string[] = [];

  const fakeFetcher: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.startsWith("https://search.yahoo.com/")) {
      return new Response(
        `<a href="https://r.search.yahoo.com/_ylt=1/RU=https%3A%2F%2Fng.indeed.com%2Fjobs/RK=2/RS=abc">Indeed</a>
         <a href="https://r.search.yahoo.com/_ylt=2/RU=https%3A%2F%2Fknowncompany.ng%2Fcareers/RK=2/RS=def">Known</a>
         <a href="https://r.search.yahoo.com/_ylt=3/RU=https%3A%2F%2Fbrandnewfintech.ng%2Fcareers/RK=2/RS=ghi">BrandNew</a>`,
        { status: 200 }
      );
    }
    if (url.startsWith("https://api.openalex.org/")) {
      return Response.json({
        results: [{ display_name: "Lagos Tech Institute", homepage_url: "https://lagostech.edu.ng/" }],
      });
    }
    if (url.startsWith("https://freehire.me/")) {
      return Response.json({ data: [] });
    }
    return Response.json({});
  };

  const result = await discoverAndScrapeCareerPages(
    { location: "Lagos, Nigeria", maxSites: 4, autoSchedule: true },
    {
      fetcher: fakeFetcher,
      getKnownHosts: async () => new Set(["knowncompany.ng"]),
      fetchHtml: async (targetUrl) => {
        if (targetUrl === "https://lagostech.edu.ng/") {
          return {
            html: `<a href="/careers">Join Us / Careers</a>`,
            finalUrl: targetUrl,
          };
        }
        return { html: "", finalUrl: targetUrl };
      },
      scrapePage: async ({ url, companyName }) => ({
        sourceUrl: url,
        finalUrl: url,
        companyName: companyName || (url.includes("brandnewfintech") ? "BrandNew Fintech" : "Lagos Tech Institute"),
        strategy: "embedded-script",
        fetched: 1,
        selected: 1,
        invalid: 0,
        jobs: [
          {
            title: url.includes("brandnewfintech") ? "Platform Engineer" : "Systems Administrator",
            company: url.includes("brandnewfintech") ? "BrandNew Fintech" : "Lagos Tech Institute",
            description: "Build and operate production infrastructure for teams in Lagos, Nigeria.",
            location: "Lagos, Nigeria",
            remoteType: "HYBRID",
            atsPlatform: "OTHER",
            applicationUrl: `${url}#role-1`,
            externalJobId: `career:${url.includes("brandnewfintech") ? "bnf1" : "lti1"}`,
          },
        ],
      }),
      persist: async (job) => {
        persistedTitles.push(`${job.company}: ${job.title}`);
        return { id: "id_1", embedded: true, created: true };
      },
      registerSchedule: async (url) => {
        scheduledUrls.push(url);
        return true;
      },
    }
  );

  assert.equal(result.probed, 2);
  assert.equal(result.saved, 2);
  assert.equal(result.embedded, 2);
  assert.deepEqual(persistedTitles.sort(), [
    "BrandNew Fintech: Platform Engineer",
    "Lagos Tech Institute: Systems Administrator",
  ]);
  assert.deepEqual(scheduledUrls.sort(), [
    "https://brandnewfintech.ng/careers",
    "https://lagostech.edu.ng/careers",
  ]);
});
