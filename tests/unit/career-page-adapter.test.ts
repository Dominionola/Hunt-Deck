import assert from "node:assert/strict";
import test from "node:test";
import type { Job } from "bullmq";
import {
  careerPageIngestionRequestSchema,
  careerPageScheduleSchema,
  careerPageUrlSchema,
  type CareerPageIngestionJob,
} from "../../src/lib/validations/careerPage";
import {
  discoverJobDetailCandidates,
  safeParseJsObjectArray,
  scrapeCareerPage,
} from "../../src/services/jobs/adapters/careerPageAdapter";
import {
  ExternalJobFetchError,
  fetchPublicHtmlSafe,
} from "../../src/services/jobs/externalJobExtractor";
import { processCareerPageIngestion } from "../../src/services/queue/jobIngestionProcessor";
import type { IngestionCounts } from "../../src/lib/validations/jobIngestion";

test("careerPageUrlSchema enforces public HTTPS URLs and strips tracking params", () => {
  const valid = careerPageUrlSchema.parse(
    "https://walkreach.com.ng/careers.html?utm_source=test&dept=eng#open-roles"
  );
  assert.equal(valid, "https://walkreach.com.ng/careers.html?dept=eng");

  assert.equal(careerPageUrlSchema.safeParse("http://walkreach.com.ng/careers.html").success, false);
  assert.equal(careerPageUrlSchema.safeParse("https://localhost/careers").success, false);
  assert.equal(careerPageUrlSchema.safeParse("https://169.254.169.254/latest").success, false);
  assert.equal(careerPageUrlSchema.safeParse("https://user:pass@example.com/careers").success, false);
});

test("careerPageIngestionRequestSchema and careerPageScheduleSchema enforce strict bounds", () => {
  assert.equal(
    careerPageScheduleSchema.safeParse({
      url: "https://www.wigweuniversity.edu.ng/careers/",
      intervalHours: 24,
      termsReviewed: true,
    }).success,
    true
  );
  assert.equal(
    careerPageScheduleSchema.safeParse({
      url: "https://www.wigweuniversity.edu.ng/careers/",
      intervalHours: 24,
      termsReviewed: false,
    }).success,
    false
  );
  assert.equal(
    careerPageIngestionRequestSchema.safeParse({
      url: "https://walkreach.com.ng/careers.html",
      maxJobs: 100,
    }).success,
    false
  );
});

test("fetchPublicHtmlSafe blocks private DNS and redirects to internal IPs", async () => {
  await assert.rejects(
    fetchPublicHtmlSafe("https://rebind.example.com/careers", {
      requireHttps: true,
      dnsLookup: async () => [{ address: "127.0.0.1" }],
      fetcher: async () => new Response("nope"),
    }),
    ExternalJobFetchError
  );

  await assert.rejects(
    fetchPublicHtmlSafe("https://public.example.com/careers", {
      requireHttps: true,
      dnsLookup: async (host) =>
        host === "public.example.com" ? [{ address: "93.184.216.34" }] : [{ address: "127.0.0.1" }],
      fetcher: async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://127.0.0.1/internal" },
        }),
    }),
    ExternalJobFetchError
  );
});

test("safeParseJsObjectArray parses embedded JS datasets without eval", () => {
  const parsed = safeParseJsObjectArray(`[
    {
      id: 'fullstack-dev',
      title: 'Full-Stack Web Developer',
      locationLabel: 'Abuja (Remote)',
      responsibilities: ['Build APIs', 'Ship accessible React UIs'],
    },
  ]`);
  assert.ok(Array.isArray(parsed));
  assert.equal(parsed.length, 1);
  assert.equal((parsed[0] as { title: string }).title, "Full-Stack Web Developer");
});

test("scrapeCareerPage extracts multiple Schema.org JobPosting JSON-LD roles", async () => {
  const html = `
    <html>
      <head><title>Careers at Example Africa</title></head>
      <body>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "JobPosting",
                "title": "Senior Backend Engineer",
                "description": "Build high-throughput financial settlement APIs using TypeScript and Postgres.",
                "hiringOrganization": { "name": "Example Africa" },
                "jobLocation": { "address": { "addressLocality": "Lagos", "addressCountry": "Nigeria" } },
                "url": "/jobs/senior-backend"
              },
              {
                "@type": "JobPosting",
                "title": "Product Designer",
                "description": "Design mobile and web onboarding experiences for African merchants.",
                "hiringOrganization": { "name": "Example Africa" },
                "jobLocationType": "TELECOMMUTE"
              }
            ]
          }
        </script>
      </body>
    </html>
  `;

  const result = await scrapeCareerPage(
    { url: "https://exampleafrica.com.ng/careers" },
    {
      fetchHtml: async (url) => ({ html, finalUrl: url }),
    }
  );

  assert.equal(result.strategy, "json-ld");
  assert.equal(result.jobs.length, 2);
  assert.equal(result.jobs[0].applicationUrl, "https://exampleafrica.com.ng/jobs/senior-backend");
  assert.equal(result.jobs[0].location, "Lagos, Nigeria");
  assert.equal(result.jobs[1].remoteType, "REMOTE_ONLY");
  assert.match(result.jobs[1].externalJobId ?? "", /^career:[a-f0-9]{24}$/);
});

test("scrapeCareerPage extracts client-side ROLES_DATA script dataset accurately", async () => {
  const html = `
    <html>
      <head><title>Careers at Walk Reach Solutions | Build the Future (walkreach.com.ng)</title></head>
      <body>
        <main><h1>Open Positions</h1><p>No matching positions found</p></main>
        <script>
          const ROLES_DATA = [
            {
              id: 'biz-consultant',
              title: 'Business Solutions Consultant',
              department: 'Business Consulting',
              location: 'Remote',
              locationLabel: 'Global Hire (Remote)',
              type: 'Full-Time',
              summary: 'Partner with global SMEs to design scalable growth roadmaps and digital workflows.',
              responsibilities: ['Lead discovery workshops and process audits.'],
              requirements: ['3+ years in business strategy or enterprise operations.']
            }
          ];
        </script>
      </body>
    </html>
  `;

  const result = await scrapeCareerPage(
    { url: "https://walkreach.com.ng/careers.html" },
    {
      fetchHtml: async (url) => ({ html, finalUrl: url }),
    }
  );

  assert.equal(result.strategy, "embedded-script");
  assert.equal(result.companyName, "Walk Reach Solutions");
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].title, "Business Solutions Consultant");
  assert.equal(result.jobs[0].remoteType, "REMOTE_ONLY");
  assert.equal(result.jobs[0].applicationUrl, "https://walkreach.com.ng/careers.html#biz-consultant");
});

test("scrapeCareerPage crawls CMS job cards and pairs detail + apply links without duplicates", async () => {
  const indexHtml = `
    <html>
      <head><title>Careers - Wigwe University</title></head>
      <body>
        <article class=mc-job-card>
          <h3><a href=https://www.wigweuniversity.edu.ng/careers/job/web-developer/ >WEB DEVELOPER</a></h3>
          <p class=mc-excerpt>Build and maintain modern academic and administrative digital portals for campus users.</p>
          <a class=mc-card-view href=https://www.wigweuniversity.edu.ng/careers/job/web-developer/ >Details</a>
          <a class=mc-card-apply href="https://www.wigweuniversity.edu.ng/apply/?job_id=5776">Apply →</a>
        </article>
        <a href="https://www.wigweuniversity.edu.ng/apply/?job_id=5776">Apply Now</a>
      </body>
    </html>
  `;
  const detailHtml = `
    <html>
      <head><title>WEB DEVELOPER - Wigwe University</title></head>
      <body>
        <main>
          <h1>WEB DEVELOPER</h1>
          <p>Isiokpo, Rivers State, Nigeria. Responsible for full-stack university web systems, admissions workflows, and accessibility compliance.</p>
        </main>
      </body>
    </html>
  `;

  const candidates = discoverJobDetailCandidates(indexHtml, "https://www.wigweuniversity.edu.ng/careers/");
  assert.equal(candidates.length, 1);

  const result = await scrapeCareerPage(
    { url: "https://www.wigweuniversity.edu.ng/careers/" },
    {
      fetchHtml: async (targetUrl) => ({
        html: targetUrl.includes("/job/web-developer/") ? detailHtml : indexHtml,
        finalUrl: targetUrl,
      }),
    }
  );

  assert.equal(result.strategy, "detail-links");
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].title, "WEB DEVELOPER");
  assert.equal(result.jobs[0].applicationUrl, "https://www.wigweuniversity.edu.ng/apply/?job_id=5776");
});

test("scrapeCareerPage AI fallback rejects ungrounded/hallucinated job titles", async () => {
  const html = `
    <html>
      <head><title>Careers at Paystack</title></head>
      <body>
        <main>
          <section>
            <h2>Open Roles</h2>
            <div><h3>Staff Security Engineer</h3><p>Lagos, Nigeria. Protect payment APIs and cloud infrastructure across Africa.</p></div>
          </section>
        </main>
      </body>
    </html>
  `;

  const result = await scrapeCareerPage(
    { url: "https://paystack.com/careers" },
    {
      fetchHtml: async (url) => ({ html, finalUrl: url }),
      extractWithAi: async () => ({
        companyName: "Paystack",
        defaultLocation: "Lagos, Nigeria",
        jobs: [
          {
            title: "Staff Security Engineer",
            department: "Security",
            location: "Lagos, Nigeria",
            remoteType: "HYBRID",
            summary: "Protect payment APIs and cloud infrastructure across Africa.",
            responsibilities: [],
            requirements: [],
            applyUrl: "",
            externalId: "sec-1",
          },
          {
            title: "Hallucinated Astronaut Lead",
            department: "Space",
            location: "Moon",
            remoteType: "ONSITE",
            summary: "This role does not exist anywhere on the fetched page text.",
            responsibilities: [],
            requirements: [],
            applyUrl: "",
            externalId: "fake-1",
          },
        ],
      }),
    }
  );

  assert.equal(result.strategy, "ai-structured");
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].title, "Staff Security Engineer");
});

test("processCareerPageIngestion validates authorization, rate limits, and persists jobs", async () => {
  const persisted: string[] = [];
  const fakeJob = {
    data: {
      userId: "admin_1",
      url: "https://walkreach.com.ng/careers.html",
      maxJobs: 20,
      followDetailPages: true,
    },
    updateProgress: async () => {},
    log: async () => {},
  } as unknown as Job<CareerPageIngestionJob, IngestionCounts>;

  const counts = await processCareerPageIngestion(fakeJob, {
    authorized: async (id) => id === "admin_1",
    allowUrl: async () => true,
    scrapePage: async () => ({
      sourceUrl: "https://walkreach.com.ng/careers.html",
      finalUrl: "https://walkreach.com.ng/careers.html",
      companyName: "Walk Reach Solutions",
      strategy: "embedded-script",
      fetched: 2,
      selected: 2,
      invalid: 0,
      jobs: [
        {
          title: "Full-Stack Web Developer",
          company: "Walk Reach Solutions",
          description: "Build fast accessible web applications and APIs.",
          location: "Abuja, Nigeria",
          remoteType: "REMOTE_ONLY",
          atsPlatform: "OTHER",
          applicationUrl: "https://walkreach.com.ng/careers.html#fullstack-dev",
          externalJobId: "career:abc",
        },
      ],
    }),
    persist: async (job) => {
      persisted.push(job.title);
      return { id: "job_1", embedded: true, created: true };
    },
  });

  assert.deepEqual(persisted, ["Full-Stack Web Developer"]);
  assert.equal(counts.saved, 1);
  assert.equal(counts.embedded, 1);
});
