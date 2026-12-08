import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateTotalExperienceYears,
  condenseForOnePage,
  evaluateResumeHireability,
} from "../../src/services/parsing/hireabilityScorer";
import type { ResumeParsedData } from "../../src/lib/validations/resume";

describe("hireabilityScorer", () => {
  it("merges overlapping experience intervals instead of multiplying role count", () => {
    const years = calculateTotalExperienceYears([
      { company: "FlyRank", title: "Intern", startDate: "June 2026", isCurrent: true, bullets: [] },
      { company: "TheBuildLayer", title: "Dev", startDate: "January 2026", isCurrent: true, bullets: [] },
      { company: "M4ACE", title: "Dev", startDate: "February 2025", endDate: "September 2026", isCurrent: false, bullets: [] },
    ]);
    assert.ok(years > 1.5);
    assert.ok(years < 3);
  });

  it("scores weak/unquantified resumes honestly and flags tutorial phrasing", () => {
    const resume: ResumeParsedData = {
      fullName: "Dominion Samuel",
      email: "test@example.com",
      summary: "Web developer with experience building responsive websites and AI tools.",
      skills: ["TypeScript", "React", "Next.js", "Docker fundamentals"],
      experience: [
        {
          company: "FlyRank AI",
          title: "Backend AI Engineering Intern",
          startDate: "June 2026",
          isCurrent: true,
          bullets: [
            "Completed a guided Docker project, setting up a PostgreSQL container using Cursor.",
            "Built a URL shortener with Python Flask and Redis.",
            "Built a job application tracker using Node.js.",
          ],
        },
        {
          company: "TheBuildLayer",
          title: "Independent Web & App Developer",
          startDate: "January 2026",
          isCurrent: true,
          bullets: [
            "Designed a mobile streaming alternative cutting monthly costs from $5,000 to $458, a 91% reduction.",
            "Added admin analytics and programme scheduling.",
          ],
        },
        {
          company: "Self-employed",
          title: "Freelance Shopify Web Developer",
          startDate: "September 2023",
          endDate: "February 2024",
          isCurrent: false,
          bullets: ["Built Shopify websites on a freelance basis."],
        },
      ],
      education: [{ institution: "Landmark University", degree: "B.Sc. Computer Science" }],
      projects: [
        {
          name: "ACE",
          description: "Built a document Q&A app with Next.js and Supabase pgvector.",
          technologies: ["Next.js", "Supabase"],
        },
      ],
    };

    const report = evaluateResumeHireability(resume);
    assert.ok(report.overallScore < 70);
    assert.equal(report.recommendedPageCount, 1);
    assert.ok(report.weakBullets.some((w) => w.bullet.includes("guided Docker project")));
    assert.ok(report.topFixes.some((f) => f.id === "quantify-bullets"));
    assert.ok(report.topFixes.some((f) => f.id === "remove-skill-qualifiers"));
  });

  it("rewards quantified X-Y-Z resumes with Interview-Ready rank", () => {
    const strong: ResumeParsedData = {
      fullName: "Jane Doe",
      email: "jane@example.com",
      summary:
        "Full-Stack Engineer with 3+ years shipping Next.js and Node.js systems, cutting infra costs by 91% and serving 15k+ monthly users.",
      skills: ["TypeScript", "React", "Next.js", "Node.js", "PostgreSQL", "Docker"],
      experience: [
        {
          company: "Acme",
          title: "Full-Stack Engineer",
          startDate: "January 2024",
          isCurrent: true,
          bullets: [
            "Architected a Cloudflare Workers video pipeline, cutting monthly streaming costs by 91% ($5,000 to $458).",
            "Optimized PostgreSQL queries and Redis caching, reducing p95 API latency by 48% across 120k daily requests.",
            "Shipped role-based admin analytics used by 45+ church operators weekly with 99.9% uptime.",
          ],
        },
      ],
      education: [{ institution: "State University", degree: "B.Sc. Computer Science" }],
      projects: [
        {
          name: "ACE",
          description: "Built a RAG study assistant serving 400+ students with 320ms median retrieval latency.",
          technologies: ["Next.js", "pgvector"],
        },
      ],
    };

    const report = evaluateResumeHireability(strong);
    assert.ok(report.overallScore >= 85);
    assert.equal(report.rankTier, "Interview-Ready");
  });

  it("preserves total years of experience and original roleIndex when older roles are hidden", () => {
    const resume: ResumeParsedData = {
      fullName: "Dominion Samuel",
      email: "test@example.com",
      summary:
        "Full-Stack Developer with 3+ years shipping Next.js and PostgreSQL apps, cutting streaming costs by 91% ($5,000 to $458).",
      skills: ["TypeScript", "Next.js", "PostgreSQL"],
      experience: [
        {
          company: "Royal FM",
          title: "IT Support Officer",
          startDate: "February 2024",
          endDate: "January 2025",
          isCurrent: false,
          hidden: true,
          bullets: ["Maintained systems."],
        },
        {
          company: "FlyRank AI",
          title: "Backend AI Engineering Intern",
          startDate: "June 2026",
          isCurrent: true,
          bullets: [
            "Containerized a 3-service stack (Flask, PostgreSQL, Redis) with Docker Compose.",
            "Completed a guided Docker project, setting up a PostgreSQL container.",
          ],
        },
      ],
      education: [],
      projects: [],
    };

    const report = evaluateResumeHireability(resume);
    // Career years must include hidden 2024 role (>= 1.3 yrs), not just June 2026 role
    assert.ok(report.estimatedYearsExperience >= 1.3);
    // 3-service stack is recognized as quantified (1 of 2 bullets)
    assert.equal(report.quantifiedBullets, 1);
    assert.equal(report.totalBullets, 2);
    // Weak bullet roleIndex must point to original index 1 (FlyRank AI), not filtered index 0
    assert.equal(report.weakBullets[0]?.roleIndex, 1);
    assert.equal(report.weakBullets[0]?.bulletIndex, 1);
  });

  it("merges split same-company roles and awards 100% Role & Project Depth for 2+ quantified projects", () => {
    const resume: ResumeParsedData = {
      fullName: "Dominion Samuel",
      email: "test@example.com",
      summary:
        "Full-Stack Developer with 3+ years shipping Next.js and PostgreSQL apps, cutting streaming costs by 91% ($5,000 to $458).",
      skills: ["TypeScript", "Next.js", "PostgreSQL"],
      experience: [
        {
          company: "M4ACE",
          title: "Frontend and Backend Development",
          startDate: "February 2025",
          endDate: "September 2026",
          isCurrent: false,
          bullets: ["Developed responsive React and Next.js interfaces across 4 feature modules."],
        },
        {
          company: "M4ACE",
          title: "Backend Developer",
          startDate: "April 2026",
          endDate: "September 2026",
          isCurrent: false,
          hidden: true,
          bullets: ["Led backend development for Ceeravo across 12 PostgreSQL tables."],
        },
      ],
      education: [],
      projects: [
        {
          name: "HuntDeck",
          description: "Architected a 5-dimension Hireability scorer and 3-pass ATS tailor.",
          technologies: ["Next.js", "TypeScript"],
        },
        {
          name: "New Vision TV",
          description: "Built a streaming pipeline cutting costs by 91% across 4 content modules.",
          technologies: ["React Native", "Cloudflare Workers"],
        },
      ],
    };

    const condensed = condenseForOnePage(resume);
    assert.equal(condensed.experience.length, 1);
    assert.equal(condensed.experience[0].bullets.length, 2);

    const report = evaluateResumeHireability(condensed);
    assert.equal(report.dimensions.roleAndProjectDepth, 100);
    assert.equal(report.isOptimal, true);
    assert.equal(report.topFixes.length, 0);
  });
});
