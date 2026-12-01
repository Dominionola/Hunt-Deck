import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  parseLinkedInPdfText,
  toRawLinkedInProfile,
} from "../../src/services/linkedin/linkedinPdfParser";
import {
  auditLinkedInProfile,
  isCleanCustomUrl,
} from "../../src/services/linkedin/profileScorer";

const REALISTIC_TWO_COL_PDF = `Contact
www.linkedin.com/in/dominion-ola
(LinkedIn)
Top Skills
TypeScript
Next.js
PostgreSQL
Certifications
AWS Certified Developer, Amazon
Dominion Ola
Senior Full-Stack Engineer | TypeScript · Next.js · PostgreSQL
Lagos, Nigeria
Summary
Built distributed hiring pipelines serving 50,000+ monthly active users and cut p99 latency by 40%.

• Architected BullMQ workers on Redis and PostgreSQL
• Shipped TypeScript APIs on Cloudflare Workers

Actively exploring Senior Full-Stack Engineer roles — message me to connect.
Experience
HuntDeck Labs
Senior Full-Stack Engineer
Jan 2023 - Present · 3 yrs
Lagos, Nigeria
Built the end-to-end resume extraction and vector matching pipeline using PostgreSQL and Next.js.
Projects
HuntDeck AI
Built an ATS resume matcher with 1,024-dim vector embeddings.
Education
University of Lagos
B.Sc. Computer Science`;

describe("LinkedIn PDF Parser & Dual Benchmark Scoring", () => {
  it("extracts customUrl, projects, and non-bulleted experience paragraphs from PDF text", () => {
    const parsed = parseLinkedInPdfText(REALISTIC_TWO_COL_PDF, 2);

    assert.equal(parsed.customUrl, "https://www.linkedin.com/in/dominion-ola");
    assert.equal(parsed.projects.length, 1);
    assert.equal(parsed.projects[0].name, "HuntDeck AI");
    assert.ok(parsed.projects[0].description?.includes("1,024-dim"));
    assert.equal(parsed.experience.length, 1);
    assert.ok(parsed.experience[0].bullets.length >= 1);
    assert.ok(parsed.experience[0].bullets[0].includes("vector matching pipeline"));

    const raw = toRawLinkedInProfile(parsed);
    assert.equal(raw.customUrl, "https://www.linkedin.com/in/dominion-ola");
    assert.equal(raw.projects?.length, 1);
  });

  it("distinguishes clean custom LinkedIn URLs from default random-digit handles", () => {
    assert.equal(isCleanCustomUrl("https://www.linkedin.com/in/dominion-ola"), true);
    assert.equal(isCleanCustomUrl("https://www.linkedin.com/in/john-doe-482910a2"), false);
    assert.equal(isCleanCustomUrl("https://www.linkedin.com/in/jane-smith-123456"), false);
    assert.equal(isCleanCustomUrl(undefined), false);
  });

  it("computes Resume Worded 5-section /10 scores and Mod Checklist % + tier", () => {
    const parsed = parseLinkedInPdfText(REALISTIC_TWO_COL_PDF, 2);
    const raw = toRawLinkedInProfile(parsed);
    const audit = auditLinkedInProfile(raw, ["TypeScript", "Next.js", "PostgreSQL"]);

    assert.ok(audit.sectionScores.headline >= 8);
    assert.ok(audit.sectionScores.summary >= 5);
    assert.ok(audit.sectionScores.education >= 8);
    assert.ok(audit.sectionScores.other >= 5);

    assert.ok(audit.modChecklist.percentage > 0);
    assert.ok(audit.modChecklist.totalCount >= 16);
    assert.ok(
      ["Recruiter Ready", "In Progress", "Needs Rework"].includes(
        audit.modChecklist.tier,
      ),
    );
    assert.equal(
      audit.modChecklist.items.find((i) => i.id === "custom_url")?.passed,
      true,
    );
    assert.equal(
      audit.modChecklist.items.find((i) => i.id === "projects_section")?.passed,
      true,
    );
    assert.ok(audit.coreChecks.headline.length >= 4);
    assert.ok(audit.coreChecks.summary.length >= 5);
    assert.equal(audit.experienceRoles.length, 1);
    assert.ok(audit.experienceRoles[0].jobScore >= 6);
  });
});
