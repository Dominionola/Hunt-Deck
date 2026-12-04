import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { jobQuerySchema } from "../../src/lib/validations/job";
import {
  expandLocationSearchTerms,
  isGlobalRemoteLocationTag,
} from "../../src/services/jobs/locationFilter";
import { searchGlobalLocations } from "../../src/services/jobs/globalLocations";

describe("jobQuerySchema locations", () => {
  it("parses comma-separated multiple location tags", () => {
    const parsed = jobQuerySchema.safeParse({
      locations: "Lagos, Nigeria,London, UK,Worldwide",
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.deepEqual(parsed.data.locations, ["Lagos", "Nigeria", "London", "UK", "Worldwide"]);
    }
  });

  it("caps location tags at 10 unique items", () => {
    const tooMany = Array.from({ length: 12 }, (_, i) => `City${i}`).join(",");
    const parsed = jobQuerySchema.safeParse({ locations: tooMany });
    assert.equal(parsed.success, false);
  });
});

describe("expandLocationSearchTerms", () => {
  it("expands country/region aliases and extracts city from City, Country format", () => {
    const terms = expandLocationSearchTerms(["Lagos, Nigeria", "UK"]);
    assert.ok(terms.includes("Lagos, Nigeria"));
    assert.ok(terms.includes("Lagos"));
    assert.ok(terms.includes("UK"));
    assert.ok(terms.includes("united kingdom"));
    assert.ok(terms.includes("london"));
  });

  it("identifies global remote tags", () => {
    assert.equal(isGlobalRemoteLocationTag("Worldwide"), true);
    assert.equal(isGlobalRemoteLocationTag("Remote"), true);
    assert.equal(isGlobalRemoteLocationTag("Nigeria"), false);
  });
});

describe("searchGlobalLocations (country-state-city)", () => {
  it("finds cities and states worldwide without hardcoding", async () => {
    const ibadan = await searchGlobalLocations("Ibadan", 10);
    assert.ok(ibadan.some((r) => r.label.includes("Ibadan") && r.label.includes("Nigeria")));

    const kumasi = await searchGlobalLocations("Kumasi", 10);
    assert.ok(kumasi.some((r) => r.label.includes("Kumasi") && r.label.includes("Ghana")));

    const manchester = await searchGlobalLocations("Manchester", 10);
    assert.ok(manchester.some((r) => r.label.includes("Manchester")));

    const tokyo = await searchGlobalLocations("Tokyo", 10);
    assert.ok(tokyo.some((r) => r.label.includes("Tokyo") && r.label.includes("Japan")));
  });
});
