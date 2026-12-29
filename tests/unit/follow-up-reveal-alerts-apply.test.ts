import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { buildFollowUpContext } from "../../src/features/applications/followUpContext";
import {
  formatJobCompensation,
  loadLiveRevealMatches,
} from "../../src/features/onboarding/revealMatches";
import { dispatchFirstMoverAlert } from "../../src/services/alerts/notificationService";
import { mapAtsFormFields } from "../../src/services/automation/atsFormMapper";
import { detectAtsPlatformFromUrl } from "../../src/services/automation/supervisedApplyOrchestrator";
import { GET as getAlerts, POST as postAlerts } from "../../src/app/api/alerts/first-mover/route";

describe("CRM Follow-Up Context Builder", () => {
  it("uses signed-in user and primary resume links without hardcoded demo fallbacks", () => {
    const ctx = buildFollowUpContext({
      application: {
        id: "app_1",
        company: "Linear",
        role: "Senior Product Engineer",
        location: "Remote",
        workArrangement: "remote",
        salary: "$190k",
        fitScore: 91,
        stage: "applied",
        notes: [],
        tags: ["TypeScript", "React", "Target Role"],
        source: "ashby",
      },
      user: { name: "Ada Lovelace", email: "ada@example.com" },
      parsedResume: {
        fullName: "Ada Byron",
        email: "ada@example.com",
        skills: ["TypeScript", "PostgreSQL"],
        experience: [],
        education: [],
        projects: [{ name: "Engine", description: "Analytical engine", technologies: ["TS"], url: "https://ada.dev/engine" }],
      },
    });

    assert.equal(ctx.candidateName, "Ada Byron");
    assert.equal(ctx.candidateEmail, undefined);
    assert.equal(ctx.portfolioUrl, "https://ada.dev/engine");
    assert.ok(ctx.technicalInsightHook?.includes("TypeScript"));
    assert.ok(!JSON.stringify(ctx).includes("Alex Rivera"));
    assert.ok(!JSON.stringify(ctx).includes("recruiter@target.com"));
  });
});

describe("Onboarding Step 4 Live Reveal Loader", () => {
  it("prefers /api/jobs/matches when personalized results are ready", async () => {
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return new Response(
        JSON.stringify({
          success: true,
          personalization: "ready",
          items: [
            {
              id: "job_live_1",
              title: "Senior TypeScript Engineer",
              company: "PostHog",
              location: "Remote",
              remoteType: "REMOTE_ONLY",
              atsPlatform: "ASHBY",
              applicationUrl: "https://jobs.ashbyhq.com/posthog/1",
              postedAt: new Date().toISOString(),
              salaryMin: 160000,
              salaryMax: 210000,
              companySummary: "Open-source product analytics.",
              techStack: ["TypeScript", "React"],
              semanticSimilarity: 91.4,
              matchesTargetRole: true,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const result = await loadLiveRevealMatches({
      candidateSkills: [{ name: "TypeScript", category: "Languages", isVerified: true }],
      targetTitles: ["Senior TypeScript Engineer"],
      workArrangement: "REMOTE_ONLY",
      fetcher,
    });

    assert.equal(result.source, "personalized");
    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].companyName, "PostHog");
    assert.equal(result.matches[0].fitScore, 91);
    assert.equal(result.matches[0].scoreSource, "semantic");
    assert.ok(calls[0].startsWith("/api/jobs/matches?"));
  });

  it("falls back to /api/jobs catalog when in scratch mode", async () => {
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return new Response(
        JSON.stringify({
          success: true,
          items: [
            {
              id: "job_cat_1",
              title: "Backend Engineer",
              company: "Supabase",
              location: "Remote",
              remoteType: "REMOTE_ONLY",
              atsPlatform: "GREENHOUSE",
              applicationUrl: "https://boards.greenhouse.io/supabase/1",
              postedAt: new Date().toISOString(),
              salaryMin: null,
              salaryMax: null,
              techStack: ["PostgreSQL", "TypeScript"],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const result = await loadLiveRevealMatches({
      candidateSkills: [{ name: "PostgreSQL", category: "Cloud", isVerified: true }],
      isScratchMode: true,
      fetcher,
    });

    assert.equal(result.source, "catalog");
    assert.equal(result.matches[0].companyName, "Supabase");
    assert.equal(result.matches[0].compensationRange, "Compensation unlisted");
    assert.ok(calls.every((u) => u.startsWith("/api/jobs?")));
  });

  it("formats compensation honestly", () => {
    assert.equal(formatJobCompensation(120000, 150000), "$120,000 – $150,000");
    assert.equal(formatJobCompensation(140000, null), "$140,000+");
    assert.equal(formatJobCompensation(null, null), "Compensation unlisted");
  });

  it("relaxes remoteType before dropping titles and never surfaces unrelated broad jobs", async () => {
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("remoteType=HYBRID")) {
        return new Response(JSON.stringify({ success: true, personalization: "ready", items: [] }), { status: 200 });
      }
      if (url.startsWith("/api/jobs/matches?") && url.includes("titles=Graphic")) {
        return new Response(
          JSON.stringify({
            success: true,
            personalization: "ready",
            items: [
              {
                id: "job_gd_1",
                title: "Graphic Designer",
                company: "Cata-Kor",
                location: "Anywhere in the World",
                remoteType: "REMOTE_ONLY",
                atsPlatform: "OTHER",
                applicationUrl: "https://example.com/jobs/gd",
                postedAt: new Date().toISOString(),
                salaryMin: null,
                salaryMax: null,
                techStack: ["Figma", "Illustrator"],
                semanticSimilarity: 78,
                matchesTargetRole: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ success: true, items: [] }), { status: 200 });
    }) as typeof fetch;

    const relaxed = await loadLiveRevealMatches({
      candidateSkills: [{ name: "Figma", category: "Domains", isVerified: true }],
      targetTitles: ["Graphic Designer"],
      workArrangement: "HYBRID",
      fetcher,
    });
    assert.equal(relaxed.source, "personalized");
    assert.equal(relaxed.matches[0]?.roleTitle, "Graphic Designer");

    const unrelatedFetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/jobs?limit=6") {
        return new Response(
          JSON.stringify({
            success: true,
            items: [
              {
                id: "job_food_1",
                title: "Foods Philippines Channel Distributor Executive",
                company: "Unilever",
                location: "Taguig, Philippines",
                remoteType: "REMOTE_ONLY",
                atsPlatform: "OTHER",
                applicationUrl: "https://example.com/jobs/food",
                postedAt: new Date().toISOString(),
                salaryMin: null,
                salaryMax: null,
                techStack: ["SAP", "Route Sales"],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ success: true, personalization: "incompatible_resume", items: [] }), { status: 200 });
    }) as typeof fetch;

    const empty = await loadLiveRevealMatches({
      candidateSkills: [
        { name: "Figma", category: "Domains", isVerified: true },
        { name: "Adobe Illustrator", category: "Domains", isVerified: true },
      ],
      targetTitles: ["Graphic Designer"],
      workArrangement: "HYBRID",
      fetcher: unrelatedFetcher,
    });
    assert.equal(empty.source, "empty");
    assert.equal(empty.matches.length, 0);
  });

  it("maps Step 3 REMOTE arrangement to remoteType=REMOTE_ONLY and falls back to broad catalog on filtered error", async () => {
    const calls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith("/api/jobs/matches?")) {
        return new Response(
          JSON.stringify({ success: true, personalization: "incompatible_resume", items: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.startsWith("/api/jobs?limit=6&")) {
        return new Response(JSON.stringify({ error: "Filtered query failed" }), { status: 400 });
      }
      return new Response(
        JSON.stringify({
          success: true,
          items: [
            {
              id: "job_broad_1",
              title: "Business Process Analyst",
              company: "Acme Corp",
              location: "Remote",
              remoteType: "REMOTE_ONLY",
              atsPlatform: "OTHER",
              applicationUrl: "https://example.com/jobs/1",
              postedAt: new Date().toISOString(),
              salaryMin: null,
              salaryMax: null,
              techStack: ["SQL"],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    const result = await loadLiveRevealMatches({
      candidateSkills: [{ name: "SQL", category: "Languages", isVerified: true }],
      targetTitles: ["Business Process Analyst"],
      workArrangement: "REMOTE",
      fetcher,
    });

    assert.ok(calls[0].includes("remoteType=REMOTE_ONLY"));
    assert.ok(!calls[0].includes("remoteType=REMOTE&"));
    assert.ok(calls[1].includes("remoteType=REMOTE_ONLY"));
    assert.equal(calls[2], "/api/jobs?limit=6&titles=Business+Process+Analyst");
    assert.equal(calls[3], "/api/jobs?limit=6");
    assert.equal(result.source, "broad_catalog");
    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].roleTitle, "Business Process Analyst");
  });
});

describe("First-Mover Alerts & ATS Mapper Hardening", () => {
  it("escapes HTML in email payloads and invokes custom emailSender", async () => {
    let sentSubject = "";
    let sentHtml = "";
    const delivery = await dispatchFirstMoverAlert(
      {
        alertId: "a1",
        userId: "user_1",
        job: {
          jobId: "j1",
          title: "Engineer <script>alert(1)</script>",
          company: "Acme & Co",
          location: "Remote",
          isRemote: true,
          source: "greenhouse",
          applyUrl: "https://boards.greenhouse.io/acme/1",
          postedAt: new Date().toISOString(),
          requiredSkills: ["Go"],
          descriptionSnippet: "Build APIs",
        },
        fitScore: 90,
        matchingSkills: ["Go"],
        postedMinutesAgo: 3,
        whyAlerted: "Strong match",
        createdAt: new Date().toISOString(),
      },
      "candidate@example.com",
      {
        requireLiveDelivery: true,
        emailSender: async (payload) => {
          sentSubject = payload.subject;
          sentHtml = payload.html;
          return { id: "email_1", attempts: 1 };
        },
      }
    );

    assert.equal(delivery.deliveredEmail, true);
    assert.equal(delivery.emailDeliveryStatus, "sent");
    assert.ok(sentSubject.includes("Acme & Co"));
    assert.ok(!sentHtml.includes("<script>"));
    assert.ok(sentHtml.includes("&lt;script&gt;"));
  });

  it("rejects unauthenticated requests to /api/alerts/first-mover", async () => {
    const getRes = await getAlerts();
    assert.equal(getRes.status, 401);
    assert.equal(getRes.headers.get("cache-control"), "no-store");

    const postRes = await postAlerts(
      new Request("http://localhost:3000/api/alerts/first-mover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendEmail: false }),
      })
    );
    assert.equal(postRes.status, 401);
  });

  it("detects ATS platform from URL and omits fabricated contact fallbacks in mapAtsFormFields", () => {
    assert.equal(detectAtsPlatformFromUrl("https://boards.greenhouse.io/acme/jobs/1"), "greenhouse");
    assert.equal(detectAtsPlatformFromUrl("https://jobs.lever.co/acme/1"), "lever");
    assert.equal(detectAtsPlatformFromUrl("https://jobs.ashbyhq.com/acme/1"), "ashby");

    const mapped = mapAtsFormFields(
      "greenhouse",
      [
        { id: "email", label: "Email", type: "email", required: true },
        { id: "resume", label: "Resume", type: "file", required: true },
      ],
      { fullName: "Grace Hopper" }
    );
    assert.equal(mapped.fields.find((f) => f.fieldId === "email")?.value, "");
    assert.equal(mapped.fields.find((f) => f.fieldId === "resume")?.value, "");
  });
});
