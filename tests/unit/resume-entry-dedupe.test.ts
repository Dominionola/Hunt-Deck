import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dedupeExperience,
  dedupeProjects,
  findDuplicateExperience,
  findDuplicateProject,
  normalizeEntryKey,
} from "../../src/lib/resumeEntries";
import { normalizeMissingResumeFields } from "../../src/lib/validations/resumeExtraction";

describe("resume entry duplicate detection", () => {
  it("normalizes names regardless of case, spacing, or punctuation", () => {
    assert.equal(normalizeEntryKey("HuntDeck"), "huntdeck");
    assert.equal(normalizeEntryKey("Huntdeck"), "huntdeck");
    assert.equal(normalizeEntryKey("  Hunt-Deck!  "), "hunt deck");
  });

  it("flags an existing project by normalized name", () => {
    const projects = [{ name: "Huntdeck" }, { name: "Ceeravo" }];
    assert.equal(findDuplicateProject(projects, "HuntDeck"), true);
    assert.equal(findDuplicateProject(projects, "huntdeck "), true);
    assert.equal(findDuplicateProject(projects, "GemSolar"), false);
  });

  it("flags an existing role by normalized company and title", () => {
    const experience = [{ company: "FlyRank AI", title: "Backend AI Engineering Intern" }];
    assert.equal(findDuplicateExperience(experience, "flyrank ai", "backend ai engineering intern"), true);
    assert.equal(findDuplicateExperience(experience, "FlyRank AI", "Senior Engineer"), false);
    assert.equal(findDuplicateExperience(experience, "", "Backend AI Engineering Intern"), false);
  });

  it("dedupes extracted projects and roles keeping the first occurrence", () => {
    const projects = dedupeProjects([
      { name: "Huntdeck", description: "first" },
      { name: "HuntDeck", description: "second" },
      { name: " ", description: "keep unnamed" },
      { name: "Ceeravo", description: "kept" },
    ]);
    assert.deepEqual(projects.map((p) => p.description), ["first", "keep unnamed", "kept"]);

    const experience = dedupeExperience([
      { company: "M4ACE", title: "Developer", startDate: "2024" },
      { company: "m4ace", title: "developer", startDate: "2024" },
      { company: "M4ACE", title: "Developer", startDate: "2025" },
    ]);
    assert.equal(experience.length, 2);
  });

  it("defensively dedupes during extraction normalization", () => {
    const normalized = normalizeMissingResumeFields({
      fullName: "Synthetic Candidate",
      skills: ["TypeScript"],
      projects: [
        { name: "Huntdeck", description: "Built it", technologies: [], url: "" },
        { name: "HuntDeck", description: "Architected it", technologies: [], url: "" },
      ],
      experience: [
        { company: "Acme", title: "Engineer", location: "", startDate: "2022", endDate: "", isCurrent: false, bullets: [] },
        { company: "ACME", title: "engineer", location: "", startDate: "2022", endDate: "", isCurrent: false, bullets: [] },
      ],
    }) as { projects: Array<{ name: string }>; experience: Array<{ company: string }> };
    assert.equal(normalized.projects.length, 1);
    assert.equal(normalized.projects[0]!.name, "Huntdeck");
    assert.equal(normalized.experience.length, 1);
  });
});
