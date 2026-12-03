import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractResumeKeywords,
  interleaveAndRankFeed,
  scoreExternalJobFit,
} from "../../src/services/jobs/supplementalMatchScorer";

describe("extractResumeKeywords", () => {
  it("extracts skills and experience title tokens from parsedData", () => {
    const keywords = extractResumeKeywords({
      skills: ["TypeScript", "Next.js", { name: "PostgreSQL" }],
      experience: [{ title: "Frontend Developer" }],
    });
    assert.ok(keywords.includes("typescript"));
    assert.ok(keywords.includes("next.js"));
    assert.ok(keywords.includes("postgresql"));
    assert.ok(keywords.includes("frontend"));
    assert.ok(keywords.includes("developer"));
  });
});

describe("scoreExternalJobFit", () => {
  it("scores strong role and skill matches higher than unrelated jobs", () => {
    const context = {
      resumeKeywords: ["typescript", "react", "next.js", "tailwind"],
      targetTitles: ["Frontend Developer"],
      preferredRemote: "REMOTE_ONLY",
    };

    const strong = scoreExternalJobFit(
      {
        title: "Frontend Developer",
        description: "Build web apps with TypeScript, React, Next.js, and Tailwind CSS.",
        remoteType: "REMOTE_ONLY",
      },
      context
    );

    const weak = scoreExternalJobFit(
      {
        title: "Account Executive",
        description: "Enterprise B2B outbound sales and pipeline management.",
        remoteType: "ONSITE",
      },
      context
    );

    assert.equal(strong.matchesTargetRole, true);
    assert.equal(weak.matchesTargetRole, false);
    assert.ok(strong.score > weak.score + 25);
  });
});

describe("interleaveAndRankFeed", () => {
  it("ranks by score and interleaves ATS and supplemental sources", () => {
    const items = [
      { id: "ats-low", semanticSimilarity: 45 },
      { id: "ats-high", semanticSimilarity: 82 },
      { id: "ats-mid", semanticSimilarity: 65 },
      { id: "hn-high", semanticSimilarity: 88, isExternalFeed: true, sourceName: "Startup Hiring · Direct Contact" },
      { id: "rem-mid", semanticSimilarity: 72, isExternalFeed: true, sourceName: "Remote Worldwide" },
    ];

    const ranked = interleaveAndRankFeed(items);
    assert.deepEqual(
      ranked.map((i) => i.id),
      ["hn-high", "ats-high", "rem-mid", "ats-mid", "ats-low"]
    );
  });
});
