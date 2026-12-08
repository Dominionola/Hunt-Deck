import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { verifyNoHallucinations } from "../../src/services/ai/factChecker";
import { condenseForOnePage, evaluateResumeHireability } from "../../src/services/parsing/hireabilityScorer";
import { generateResumeDocxBuffer, generateResumePdfBytes } from "../../src/services/tailor/resumeExporter";
import type { ResumeParsedData } from "../../src/lib/validations/resume";

const sampleResume: ResumeParsedData = {
  fullName: "Dominion Samuel",
  email: "test@example.com",
  skills: ["TypeScript", "React", "Next.js", "Docker fundamentals"],
  experience: [
    {
      company: "FlyRank AI",
      title: "Backend AI Intern",
      startDate: "June 2026",
      isCurrent: true,
      bullets: ["Built a URL shortener with Python Flask and Redis."],
    },
    {
      company: "TheBuildLayer",
      title: "Web Developer",
      startDate: "January 2026",
      isCurrent: true,
      bullets: ["Cut monthly streaming costs from $5,000 to $458 (91% reduction)."],
    },
    {
      company: "M4ACE",
      title: "Backend Developer",
      startDate: "April 2026",
      endDate: "September 2026",
      isCurrent: false,
      bullets: ["Led backend development for Ceeravo with Next.js and PostgreSQL."],
    },
    {
      company: "Royal FM",
      title: "IT Support Officer",
      startDate: "February 2024",
      endDate: "January 2025",
      isCurrent: false,
      bullets: ["Maintained broadcast systems."],
    },
    {
      company: "NCDMB",
      title: "IT Support Intern",
      startDate: "June 2022",
      endDate: "September 2022",
      isCurrent: false,
      bullets: ["Managed 100+ hardware assets."],
    },
  ],
  education: [],
  projects: [],
};

describe("factChecker", () => {
  it("passes when metrics and tech exist in source or user context", () => {
    const res = verifyNoHallucinations(
      sampleResume,
      "Reduced streaming infrastructure costs by 91% using Next.js and TypeScript."
    );
    assert.equal(res.passed, true);
  });

  it("flags hallucinated metrics or unverified technologies", () => {
    const res = verifyNoHallucinations(
      sampleResume,
      "Scaled Kubernetes clusters by 400% for 50k users."
    );
    assert.equal(res.passed, false);
    assert.ok(res.unverifiedNumbers.includes("400%"));
    assert.ok(res.unverifiedTechnologies.some((t) => t.toLowerCase() === "kubernetes"));
  });
});

describe("condenseForOnePage", () => {
  it("hides older stub roles and cleans skill qualifiers without deleting data", () => {
    const condensed = condenseForOnePage(sampleResume);
    assert.equal(condensed.experience.length, 5);
    assert.equal(condensed.experience[3].hidden, true);
    assert.equal(condensed.experience[4].hidden, true);
    assert.ok(condensed.skills.includes("Docker"));
    assert.ok(!condensed.skills.includes("Docker fundamentals"));

    const report = evaluateResumeHireability(condensed);
    assert.ok(report.dimensions.concisenessAndFocus > 80);
  });
});

describe("resumeExporter", () => {
  it("generates valid PDF and DOCX binary buffers with clickable URI links", async () => {
    const payload = {
      fullName: "Dominion Samuel",
      email: "test@example.com",
      location: "Lagos, Nigeria",
      linkedinUrl: "https://linkedin.com/in/dominionsamuel",
      summary: "Full-Stack Developer shipping Next.js and TypeScript apps.",
      targetRoleTitle: "Full-Stack Web Developer",
      skills: ["TypeScript", "Next.js", "PostgreSQL"],
      roles: [
        {
          company: "TheBuildLayer",
          title: "Web Developer",
          startDate: "January 2026",
          isCurrent: true,
          bullets: ["Cut monthly streaming costs by 91% ($5,000 to $458)."],
        },
      ],
      projects: [
        {
          name: "HuntDeck",
          description: "Architected an AI job search platform with a 5-dimension Hireability scorer.",
          technologies: ["Next.js", "TypeScript"],
          url: "https://hunt-deck.dominionsamuelola.workers.dev",
        },
      ],
    };

    const pdfBytes = await generateResumePdfBytes(payload);
    const pdfHeader = Buffer.from(pdfBytes.slice(0, 5)).toString("ascii");
    assert.equal(pdfHeader, "%PDF-");

    const loaded = await PDFDocument.load(pdfBytes);
    const page = loaded.getPage(0);
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    assert.ok(annots && annots.size() >= 3, "Expected clickable link annotations in PDF");

    const uris: string[] = [];
    for (let i = 0; i < annots.size(); i++) {
      const dict = loaded.context.lookup(annots.get(i), PDFDict);
      const action = dict.lookup(PDFName.of("A"), PDFDict);
      const uriObj = action.lookup(PDFName.of("URI"), PDFString);
      uris.push(uriObj.decodeText());
    }
    assert.ok(uris.includes("https://hunt-deck.dominionsamuelola.workers.dev"));
    assert.ok(uris.includes("mailto:test@example.com"));
    assert.ok(uris.includes("https://linkedin.com/in/dominionsamuel"));

    const docxBuffer = await generateResumeDocxBuffer(payload);
    assert.equal(docxBuffer.slice(0, 2).toString("ascii"), "PK");
  });
});
