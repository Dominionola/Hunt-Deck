import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { GET as getLinkedInContext } from "../../src/app/api/linkedin/context/route";
import { POST as postLinkedInAudit } from "../../src/app/api/linkedin/audit/route";
import { POST as postLinkedInOptimize } from "../../src/app/api/linkedin/optimize/route";
import { POST as postLinkedInParsePdf } from "../../src/app/api/linkedin/parse-pdf/route";

import {
  parseLinkedInPdfText,
  toRawLinkedInProfile,
} from "../../src/services/linkedin/linkedinPdfParser";
import {
  auditLinkedInProfile,
  FOLD_CHAR_LIMIT,
} from "../../src/services/linkedin/profileScorer";
import {
  generateOptimizedHeadlines,
  generateValueFirstAbout,
  type LinkedInTone,
} from "../../src/services/linkedin/headlineAboutGenerator";
import { analyzeSkillsGap } from "../../src/services/linkedin/skillsEndorsementAnalyzer";
import { generateLinkedInAssets } from "../../src/services/linkedin/linkedinAiGenerator";

const SAMPLE_LINKEDIN_EXPORT = `Jordan Patel
Software Engineer at Northstar
Austin, TX
(LinkedIn)
www.linkedin.com/in/jordanpatel
Top Skills
TypeScript
React
PostgreSQL
Experience
Northstar Labs
Software Engineer
Mar 2022 - Present · 3 yrs
Austin, TX
• Built customer analytics APIs and background job pipelines.
• Maintained PostgreSQL schemas and React dashboards.
BrightWave
Junior Developer
Jun 2019 - Feb 2022
• Shipped internal admin tools and automated release scripts.
Education
University of Texas at Austin
B.S. Computer Science
Summary
I am a passionate software engineer with experience building web apps and APIs.`;

describe("B4: LinkedIn API Route Security & Validation", () => {
  it("GET /api/linkedin/context rejects unauthenticated requests with 401", async () => {
    const response = await getLinkedInContext();
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error?: string };
    assert.equal(body.error, "Unauthorized");
  });

  it("POST /api/linkedin/audit enforces same-origin and authentication", async () => {
    const crossOriginReq = new Request("http://localhost:3000/api/linkedin/audit", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "sec-fetch-site": "cross-site",
        "content-type": "application/json",
      },
      body: JSON.stringify({ headline: "Senior Engineer" }),
    });
    const crossRes = await postLinkedInAudit(crossOriginReq);
    assert.equal(crossRes.status, 403);

    const unauthReq = new Request("http://localhost:3000/api/linkedin/audit", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ headline: "Senior Engineer" }),
    });
    const unauthRes = await postLinkedInAudit(unauthReq);
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.headers.get("cache-control"), "no-store");
  });

  it("POST /api/linkedin/optimize enforces same-origin and authentication", async () => {
    const crossOriginReq = new Request("http://localhost:3000/api/linkedin/optimize", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "sec-fetch-site": "cross-site",
        "content-type": "application/json",
      },
      body: JSON.stringify({ tone: "modern_tech" }),
    });
    const crossRes = await postLinkedInOptimize(crossOriginReq);
    assert.equal(crossRes.status, 403);

    const unauthReq = new Request("http://localhost:3000/api/linkedin/optimize", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ tone: "modern_tech" }),
    });
    const unauthRes = await postLinkedInOptimize(unauthReq);
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.headers.get("cache-control"), "no-store");
  });

  it("POST /api/linkedin/parse-pdf enforces same-origin and authentication", async () => {
    const crossOriginReq = new Request("http://localhost:3000/api/linkedin/parse-pdf", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "sec-fetch-site": "cross-site",
      },
    });
    const crossRes = await postLinkedInParsePdf(crossOriginReq);
    assert.equal(crossRes.status, 403);

    const unauthReq = new Request("http://localhost:3000/api/linkedin/parse-pdf", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
      },
    });
    const unauthRes = await postLinkedInParsePdf(unauthReq);
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.headers.get("cache-control"), "no-store");
  });
});

describe("B4: Full LinkedIn Optimization Process (Deterministic, No Gemini API Key)", () => {
  it("runs PDF parse -> baseline audit -> deterministic rewrites -> improved re-audit", async () => {
    const previousGeminiKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      // 1. Parse exported LinkedIn PDF text
      const parsed = parseLinkedInPdfText(SAMPLE_LINKEDIN_EXPORT, 2);
      assert.equal(parsed.name, "Jordan Patel");
      assert.ok(parsed.skills.some((s) => s.name === "TypeScript"));
      assert.ok(parsed.experience.length >= 2);

      // 2. Map to RawLinkedInProfile and run Baseline ("Before") Audit
      const baselineProfile = toRawLinkedInProfile(parsed);
      const targetKeywords = [
        "TypeScript",
        "React",
        "PostgreSQL",
        "Node.js",
        "AWS",
        "Distributed Systems",
      ];
      const beforeAudit = auditLinkedInProfile(baselineProfile, targetKeywords);
      assert.equal(beforeAudit.fold.hookPresent, false); // cliché "I am a passionate..."
      assert.ok(beforeAudit.overallScore >= 0 && beforeAudit.overallScore <= 100);

      // 3. Generate Headlines & About across all 4 tones without Gemini API
      const tones: LinkedInTone[] = ["modern_tech", "executive", "warm", "roaster"];
      for (const tone of tones) {
        const headlines = generateOptimizedHeadlines({
          fullName: "Jordan Patel",
          targetRole: "Senior Full-Stack Engineer",
          yearsOfExperience: 6,
          coreSkills: ["TypeScript", "React", "PostgreSQL", "Node.js", "AWS"],
          remotePreference: "REMOTE",
          tone,
        });
        assert.equal(headlines.length, 3);
        assert.ok(headlines.every((h) => h.headline.length > 0 && h.headline.length <= 220));

        const about = generateValueFirstAbout(
          {
            fullName: "Jordan Patel",
            targetRole: "Senior Full-Stack Engineer",
            yearsOfExperience: 6,
            coreSkills: ["TypeScript", "React", "PostgreSQL", "Node.js", "AWS"],
            keyAchievements: [
              "Built customer analytics APIs serving 50,000+ monthly active users.",
              "Reduced p99 query latency by 35% through PostgreSQL indexing.",
              "Shipped internal admin tools and automated release scripts.",
            ],
          },
          tone,
        );
        assert.ok(about.aboutText.length > 100);
        assert.equal(about.aboutText.includes("Alex Rivera"), false);
      }

      // 4. Verify Grounded AI Generator falls back deterministically when GEMINI_API_KEY is unset
      const grounded = await generateLinkedInAssets({
        parsedData: {
          skills: ["TypeScript", "React", "PostgreSQL", "Node.js", "AWS"],
          summary:
            "Built customer analytics APIs serving 50,000+ users and cut PostgreSQL p99 latency by 35%.",
          experience: [
            {
              title: "Software Engineer",
              company: "Northstar Labs",
              bullets: [
                "Built customer analytics APIs serving 50,000+ monthly active users.",
                "Reduced PostgreSQL p99 query latency by 35%.",
              ],
            },
          ],
        },
        tone: "modern_tech",
        targetRole: "Senior Full-Stack Engineer",
      });
      assert.equal(grounded.generationSource, "deterministic");
      assert.ok(grounded.headlineVariants.length > 0);
      assert.ok(grounded.aboutSection.aboutText.length > 0);
      assert.equal(grounded.aboutSection.aboutText.includes("@example.com"), false);

      // 5. Re-audit ("After") with optimized headline & About
      const bestHeadline = generateOptimizedHeadlines({
        fullName: "Jordan Patel",
        targetRole: "Senior Full-Stack Engineer",
        yearsOfExperience: 6,
        coreSkills: ["TypeScript", "React", "PostgreSQL", "Node.js", "AWS"],
        remotePreference: "REMOTE",
      })[0].headline;

      const afterAudit = auditLinkedInProfile(
        {
          ...baselineProfile,
          headline: bestHeadline,
          about: grounded.aboutSection.aboutText,
        },
        targetKeywords,
      );

      assert.ok(
        afterAudit.overallScore >= beforeAudit.overallScore,
        `Expected After score (${afterAudit.overallScore}) >= Before score (${beforeAudit.overallScore})`,
      );
      assert.ok(afterAudit.fold.firstFoldSnippet.length <= FOLD_CHAR_LIMIT);

      // 6. Skills gap analysis
      const skillsGap = analyzeSkillsGap(
        (baselineProfile.skills ?? []).map((s) => s.name),
        ["TypeScript", "React", "PostgreSQL", "Node.js", "AWS"],
      );
      assert.ok(skillsGap.top3RecommendedPinned.length > 0);
      assert.ok(
        skillsGap.skillsList.some(
          (s) => s.skill === "Node.js" && s.actionRequired === "ADD_TO_LINKEDIN",
        ),
      );
    } finally {
      if (previousGeminiKey !== undefined) {
        process.env.GEMINI_API_KEY = previousGeminiKey;
      }
    }
  });
});
