import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { jobQuerySchema } from "../../src/lib/validations/job";

describe("jobQuerySchema backend filter params", () => {
  it("parses excludedKeywords, jobType, experience, visaOnly, and sort", () => {
    const parsed = jobQuerySchema.safeParse({
      excludedKeywords: "Intern,PHP,Clearance",
      jobType: "FULL_TIME",
      experience: "SENIOR",
      visaOnly: "true",
      sort: "recent",
    });

    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.deepEqual(parsed.data.excludedKeywords, ["Intern", "PHP", "Clearance"]);
      assert.equal(parsed.data.jobType, "FULL_TIME");
      assert.equal(parsed.data.experience, "SENIOR");
      assert.equal(parsed.data.visaOnly, true);
      assert.equal(parsed.data.sort, "recent");
    }
  });

  it("rejects invalid jobType or sort values", () => {
    assert.equal(jobQuerySchema.safeParse({ jobType: "INVALID" }).success, false);
    assert.equal(jobQuerySchema.safeParse({ sort: "salary_desc" }).success, false);
  });
});
