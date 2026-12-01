import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  extractSkillsFromText,
  toExtractedKeywords,
} from "../../src/services/linkedin/jobKeywordAggregator";

import {
  analyzeFirstFold,
  auditLinkedInProfile,
  deriveTargetKeywords,
  FOLD_CHAR_LIMIT,
  type RawLinkedInProfile,
} from "../../src/services/linkedin/profileScorer";

import {
  parseLinkedInPdfText,
  toRawLinkedInProfile,
} from "../../src/services/linkedin/linkedinPdfParser";

const LINKEDIN_EXPORT_TEXT = `Jane Doe
Senior Software Engineer at Acme
San Francisco, CA
(LinkedIn)
www.linkedin.com/in/janedoe
Top Skills
TypeScript
React
Node.js
Languages
English (Native or Bilingual)
Certifications
AWS Certified Solutions Architect, Amazon Web Services
Experience
Acme Corp
Senior Software Engineer
Jan 2021 - Present · 4 yrs
San Francisco, CA
• Built payment platform serving 5,000 requests/sec.
• Cut cloud infrastructure costs by 28%.
Startup Co
Software Engineer
Jun 2018 - Dec 2020
• Shipped core web app for 100k active users.
Education
UC Berkeley
B.S. Computer Science
Summary
I build high-scale cloud platforms with TypeScript, React, and Node.js.
Open to work`;

describe("LinkedIn Priority 2 — Job Keyword Aggregator", () => {
  it("extracts canonical skills from free text on word boundaries", () => {
    const counts = extractSkillsFromText(
      "We need a TypeScript engineer with React and Node.js experience. A good communicator.",
    );

    assert.ok(counts.has("TypeScript"));
    assert.ok(counts.has("React"));
    assert.ok(counts.has("Node.js"));
    // "good" must not trigger the Go language alias.
    assert.equal(counts.has("Go"), false);
  });

  it("ranks extracted keywords by relevance and caps the list", () => {
    const counts = new Map<string, number>([
      ["TypeScript", 9],
      ["React", 4],
      ["AWS", 1],
    ]);

    const keywords = toExtractedKeywords(counts, 10, 2);
    assert.equal(keywords.length, 2);
    assert.equal(keywords[0].skill, "TypeScript");
    assert.equal(keywords[0].marketFrequencyPercent, 90);
    assert.ok(keywords[0].relevanceScore >= keywords[1].relevanceScore);
  });
});

describe("LinkedIn Priority 2 — Fold Analysis", () => {
  it("scores an empty About section at zero", () => {
    const fold = analyzeFirstFold(undefined, ["TypeScript"]);
    assert.equal(fold.foldScore, 0);
    assert.equal(fold.grade, "NEEDS_IMPROVEMENT");
    assert.equal(fold.firstFoldSnippet, "");
  });

  it("flags a generic opener and surfaces keywords inside the fold", () => {
    const about =
      "I am a passionate software engineer who builds TypeScript and React platforms at scale. " +
      "I have shipped distributed systems for fintech customers across three continents, " +
      "reduced p99 latency on payment pipelines, and mentored a team of eight engineers. " +
      "I am now open to senior platform roles.";

    const fold = analyzeFirstFold(about, ["TypeScript", "React", "AWS"]);

    assert.equal(fold.hookPresent, false);
    assert.equal(fold.isTruncated, true);
    assert.equal(fold.firstFoldSnippet.length, FOLD_CHAR_LIMIT);
    assert.deepEqual(fold.keywordInFold, ["TypeScript", "React"]);
    assert.ok(fold.recommendations.some((entry) => /generic opener/i.test(entry)));
  });

  it("rewards a strong, keyword-rich fold", () => {
    const about =
      "I build TypeScript and React platforms that process 5,000 requests per second with 99.95% uptime. " +
      "Over seven years I have led migrations to Node.js microservices and cut cloud spend by 28%.";

    const fold = analyzeFirstFold(about, ["TypeScript", "React", "Node.js"]);

    assert.equal(fold.hookPresent, true);
    assert.ok(fold.keywordInFold.length >= 2);
    assert.ok(["STRONG", "FAIR"].includes(fold.grade));
    assert.ok(fold.foldScore >= 70);
  });
});

describe("LinkedIn Priority 2 — Dynamic Keywords & Audit Fold", () => {
  const profile: RawLinkedInProfile = {
    headline: "Senior Backend Engineer | Go · Kubernetes · PostgreSQL",
    about:
      "I design Go services on Kubernetes backed by PostgreSQL. I reduced infrastructure cost by 31% and led a migration serving 2M requests per day.",
    location: "Berlin, Germany",
    openToWork: true,
    skills: [
      { name: "Go" },
      { name: "Kubernetes" },
      { name: "PostgreSQL" },
      { name: "Terraform" },
    ],
    experience: [
      {
        title: "Senior Backend Engineer",
        company: "DataCo",
        bullets: ["Cut infrastructure cost by 31% while scaling to 2M requests/day."],
      },
    ],
  };

  it("derives target keywords from the profile instead of hardcoded SWE skills", () => {
    const keywords = deriveTargetKeywords(profile);
    assert.ok(keywords.includes("Go"));
    assert.ok(keywords.includes("Kubernetes"));
    assert.equal(keywords.includes("React"), false);
  });

  it("includes fold analysis and resolved keywords in the audit payload", () => {
    const audit = auditLinkedInProfile(profile);

    assert.equal(typeof audit.fold.foldScore, "number");
    assert.ok(audit.fold.firstFoldSnippet.length > 0);
    assert.ok(audit.targetKeywords.includes("Go"));
    assert.ok(audit.overallScore >= 0 && audit.overallScore <= 100);
  });
});

describe("LinkedIn Priority 2 — PDF Parser", () => {
  it("parses a LinkedIn Save-to-PDF export into structured sections", () => {
    const parsed = parseLinkedInPdfText(LINKEDIN_EXPORT_TEXT, 2);

    assert.equal(parsed.name, "Jane Doe");
    assert.equal(parsed.headline, "Senior Software Engineer at Acme");
    assert.equal(parsed.location, "San Francisco, CA");
    assert.equal(parsed.openToWork, true);
    assert.equal(parsed.pageCount, 2);

    assert.deepEqual(
      parsed.skills.map((skill) => skill.name),
      ["TypeScript", "React", "Node.js"],
    );

    assert.equal(parsed.experience.length, 2);
    assert.equal(parsed.experience[0].title, "Senior Software Engineer");
    assert.equal(parsed.experience[0].company, "Acme Corp");
    assert.equal(parsed.experience[0].startDate, "Jan 2021");
    assert.equal(parsed.experience[0].endDate, "Present");
    assert.equal(parsed.experience[0].bullets.length, 2);

    assert.equal(parsed.experience[1].title, "Software Engineer");
    assert.equal(parsed.experience[1].company, "Startup Co");
    assert.equal(parsed.experience[1].bullets.length, 1);

    assert.equal(parsed.education[0].school, "UC Berkeley");
    assert.equal(parsed.education[0].degree, "B.S. Computer Science");

    assert.equal(parsed.certifications[0].name, "AWS Certified Solutions Architect");
    assert.equal(parsed.certifications[0].authority, "Amazon Web Services");

    assert.ok(parsed.about?.includes("TypeScript"));
    assert.equal(parsed.about?.includes("Open to work"), false);
  });

  it("maps a parsed export onto RawLinkedInProfile", () => {
    const parsed = parseLinkedInPdfText(LINKEDIN_EXPORT_TEXT);
    const raw = toRawLinkedInProfile(parsed);

    assert.equal(raw.headline, parsed.headline);
    assert.equal(raw.openToWork, true);
    assert.equal(raw.skills?.length, 3);
    assert.equal(raw.experience?.[0].bullets?.length, 2);
  });
});
