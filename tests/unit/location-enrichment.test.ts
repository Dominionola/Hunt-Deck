import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { enrichLocation } from "../../src/services/jobs/locationEnrichment";
import { expandLocationSearchTerms } from "../../src/services/jobs/locationFilter";

describe("enrichLocation", () => {
  it("appends major city, state, and country for Port Harcourt-area towns", () => {
    assert.equal(
      enrichLocation("Wigwe University Campus, Isiokpo"),
      "Wigwe University Campus, Isiokpo, Port Harcourt, Rivers State, Nigeria"
    );
    assert.equal(enrichLocation("Isiokpo"), "Isiokpo, Port Harcourt, Rivers State, Nigeria");
  });

  it("is idempotent and leaves unrelated or empty locations unchanged", () => {
    const once = enrichLocation("Isiokpo, Port Harcourt, Rivers State, Nigeria");
    assert.equal(once, "Isiokpo, Port Harcourt, Rivers State, Nigeria");
    assert.equal(enrichLocation("Lagos, Nigeria"), "Lagos, Nigeria");
    assert.equal(enrichLocation(null), null);
    assert.equal(enrichLocation(""), "");
  });
});

describe("expandLocationSearchTerms Nigeria/Rivers aliases", () => {
  it("matches Isiokpo jobs from Nigeria, Port Harcourt, and Rivers State searches", () => {
    for (const tag of ["Nigeria", "Port Harcourt", "Rivers State"]) {
      const terms = expandLocationSearchTerms([tag]).map((t) => t.toLowerCase());
      assert.ok(terms.includes("isiokpo"), `${tag} should expand to isiokpo`);
      assert.ok(terms.includes("nigeria"), `${tag} should expand to nigeria`);
    }
  });
});
