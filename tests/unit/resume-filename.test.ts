import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildResumeDownloadBase,
  buildResumeDownloadName,
  normalizeResumeExtension,
} from "../../src/lib/resumeFilename";

describe("buildResumeDownloadName", () => {
  it("includes company and role so tailored resumes never collide", () => {
    assert.equal(
      buildResumeDownloadName({
        fullName: "Dominion Samuel",
        company: "Walk Reach Solutions",
        roleTitle: "Digital Marketing & Growth Specialist",
        suffix: "ats-resume",
        extension: "pdf",
      }),
      "dominion-samuel-walk-reach-solutions-digital-marketing-growth-specialist-ats-resume.pdf"
    );
  });

  it("omits company and role when not provided (master resume)", () => {
    assert.equal(
      buildResumeDownloadName({ fullName: "Dominion Samuel", suffix: "resume", extension: "docx" }),
      "dominion-samuel-resume.docx"
    );
  });

  it("falls back to candidate when fullName is empty and normalizes text extension", () => {
    assert.equal(
      buildResumeDownloadName({ fullName: "  ", extension: "text" }),
      "candidate-ats-resume.txt"
    );
    assert.equal(normalizeResumeExtension(".MD"), "md");
  });

  it("strips unsafe characters from company names", () => {
    assert.equal(
      buildResumeDownloadBase({ fullName: "Ada Lovelace", company: "AT&T / Labs", suffix: "ats-resume" }),
      "ada-lovelace-at-t-labs-ats-resume"
    );
  });
});
