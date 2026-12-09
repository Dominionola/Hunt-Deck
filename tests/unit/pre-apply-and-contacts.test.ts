import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluatePreApplyFit } from "../../src/services/matching/preApplyEvaluator";
import {
  enrichCompanyContactsWithShortcuts,
  generateOutreachDraft,
} from "../../src/services/contacts/contactIntelligenceService";
import { discoverKeyContacts } from "../../src/services/contacts/linkedInDiscovery";
import type { ResumeParsedData } from "../../src/lib/validations/resume";

const sampleCandidate: ResumeParsedData = {
  fullName: "Dominion Samuel",
  email: "dominion@example.com",
  location: "Lagos, Nigeria",
  summary: "Full-Stack Developer cutting monthly costs by 91%.",
  skills: ["TypeScript", "React", "Next.js", "Node.js", "PostgreSQL"],
  experience: [
    {
      company: "TheBuildLayer",
      title: "Full-Stack Developer",
      startDate: "January 2024",
      isCurrent: true,
      bullets: ["Designed a mobile streaming alternative cutting costs by 91% ($5,000 to $458)."],
    },
  ],
  education: [],
  projects: [],
};

describe("preApplyEvaluator", () => {
  it("rates well-aligned remote roles as STRONG_APPLY or APPLY", () => {
    const res = evaluatePreApplyFit({
      jobTitle: "Full-Stack Web Developer",
      company: "Vercel",
      description: "Looking for a Full-Stack Developer skilled in TypeScript, React, Next.js, and PostgreSQL. Remote.",
      location: "Remote",
      remoteType: "REMOTE_ONLY",
      mustHaveSkills: ["TypeScript", "React", "Next.js", "PostgreSQL"],
      candidate: sampleCandidate,
    });

    assert.ok(res.ratingOutOf5 >= 4.0);
    assert.ok(["STRONG_APPLY", "APPLY"].includes(res.verdict));
  });

  it("flags seniority stretch and US-only restriction as STRETCH or SKIP", () => {
    const res = evaluatePreApplyFit({
      jobTitle: "Staff Distributed Systems Engineer",
      company: "OpaqueCorp",
      description: "Requires 8+ years experience in Rust, Go, and Kubernetes. Must reside in the US.",
      location: "San Francisco, CA",
      mustHaveSkills: ["Rust", "Go", "Kubernetes"],
      candidate: sampleCandidate,
    });

    assert.ok(res.ratingOutOf5 < 3.0);
    assert.ok(["STRETCH", "SKIP"].includes(res.verdict));
    assert.ok(res.checks.some((c) => c.id === "seniority" && c.status === "risk"));
    assert.ok(res.checks.some((c) => c.id === "location" && c.status === "risk"));
  });
});

describe("contact shortcuts and grounded outreach", () => {
  it("always returns 1-click LinkedIn People Search shortcuts for named companies", async () => {
    const bundle = await enrichCompanyContactsWithShortcuts(
      "Stripe",
      "Full-Stack Engineer"
    );
    assert.equal(bundle.resolvedCompanyName, "Stripe");
    assert.ok(bundle.searchShortcuts.length === 3);
    assert.ok(
      bundle.searchShortcuts.every((s) =>
        s.linkedInSearchUrl.includes("linkedin.com/search/results/people")
      )
    );
    assert.ok(bundle.companyLinkedInUrl.includes("linkedin.com/company/stripe"));
  });

  it("does not hardcode 6+ years or sub-50ms latency in outreach drafts", () => {
    const draft = generateOutreachDraft(
      {
        id: "1",
        fullName: "Jane Doe",
        title: "Engineering Manager",
        companyName: "Acme",
        linkedinUrl: "",
        roleType: "hiring_manager",
        department: "Engineering",
        summarySnippet: "",
        email: "jane@acme.com",
        emailPatternUsed: "{first}",
        confidenceTier: "high_confidence",
        confidenceScore: 86,
        source: "hunter_io",
        isDismissed: false,
      },
      "Full-Stack Developer",
      "Dominion Samuel",
      ["TypeScript", "Next.js"],
      {
        experienceYears: 3,
        verifiedHighlight: "Designed a mobile streaming pipeline cutting monthly costs by 91%",
      }
    );

    assert.ok(!draft.coldEmailBody.includes("6+ years"));
    assert.ok(!draft.coldEmailBody.includes("sub-50ms"));
    assert.ok(draft.coldEmailBody.includes("3+ years"));
    assert.ok(draft.coldEmailBody.includes("91%"));
    assert.ok(draft.linkedInInMailNote.length <= 300);
  });

  it("parses routed treg.people.search output.people envelope and skips placeholders", async () => {
    const prevKey = process.env.TREG_API_KEY;
    const prevTool = process.env.TREG_PEOPLE_SEARCH_TOOL;
    const prevFetch = globalThis.fetch;

    process.env.TREG_API_KEY = "treg-test-token";
    process.env.TREG_PEOPLE_SEARCH_TOOL = "treg.people.search";

    let capturedBody: Record<string, unknown> = {};
    let capturedEndpoint = "";

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedEndpoint = String(input);
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return Response.json({
        output: {
          people: [
            {
              full_name: "Ada Lovelace",
              title: "Engineering Manager",
              linkedin_url: "https://linkedin.com/in/ada",
              summary: "Leads platform engineering at Stripe",
            },
          ],
        },
        _treg: { provider: "crustdata" },
      });
    }) as typeof fetch;

    try {
      const contacts = await discoverKeyContacts("Stripe", "Software Engineer", "stripe.com");
      assert.equal(capturedEndpoint, "https://treg.to/call/treg.people.search");
      assert.equal(capturedBody.company_domain, "stripe.com");
      assert.equal(contacts.length, 1);
      assert.equal(contacts[0].fullName, "Ada Lovelace");
      assert.equal(contacts[0].roleType, "hiring_manager");
      assert.equal(contacts[0].summarySnippet, "Leads platform engineering at Stripe");

      // Unreplaced placeholder ID must skip upstream fetch cleanly
      process.env.TREG_PEOPLE_SEARCH_TOOL = "<endpoint-id-from-treg-catalog>";
      capturedEndpoint = "";
      await discoverKeyContacts("Stripe", "Software Engineer", "stripe.com");
      assert.equal(capturedEndpoint, "");
    } finally {
      globalThis.fetch = prevFetch;
      if (prevKey === undefined) delete process.env.TREG_API_KEY;
      else process.env.TREG_API_KEY = prevKey;
      if (prevTool === undefined) delete process.env.TREG_PEOPLE_SEARCH_TOOL;
      else process.env.TREG_PEOPLE_SEARCH_TOOL = prevTool;
    }
  });
});
