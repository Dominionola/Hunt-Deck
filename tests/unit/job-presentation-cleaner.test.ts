import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractCompanyOneLiner,
  formatCleanLocation,
} from "../../src/services/jobs/jobPresentationCleaner";

describe("formatCleanLocation", () => {
  it("cleans raw 40+ ISO country code lists into readable region/country summary", () => {
    const raw =
      "ae, am, au, bd, bh, bn, cn, hk, id, il, in, iq, ir, jo, jp, kg, kh, kr, kw, kz";
    const cleaned = formatCleanLocation(raw);
    assert.ok(cleaned);
    assert.ok(cleaned.includes("+18 countries"));
    assert.ok(!cleaned.includes("ae, am, au"));
  });

  it("formats regions + country count when regions are provided", () => {
    const cleaned = formatCleanLocation(
      null,
      ["ae", "au", "jp", "sg", "in"],
      ["APAC", "Middle East"]
    );
    assert.equal(cleaned, "APAC & Middle East (5 countries)");
  });

  it("expands 1-3 ISO country codes to full names", () => {
    assert.equal(formatCleanLocation(null, ["ng", "gh"]), "Nigeria, Ghana");
  });
});

describe("extractCompanyOneLiner", () => {
  it("extracts a clean 1-sentence company description while skipping role boilerplate", () => {
    const desc =
      "Responsibilities: manage onboarding. Kantiv is a global SaaS platform helping HR teams automate candidate experience. We are looking for an HR Intern.";
    const summary = extractCompanyOneLiner("Kantiv", desc);
    assert.equal(
      summary,
      "Kantiv is a global SaaS platform helping HR teams automate candidate experience."
    );
  });
});
