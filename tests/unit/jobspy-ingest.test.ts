import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  jobspyBatchSchema,
  normalizeJobSpyBatch,
} from "../../src/services/jobs/adapters/jobspyNormalizer";

describe("jobspyBatchSchema & normalizeJobSpyBatch", () => {
  it("validates and normalizes JobSpy scraped records into RawIngestedJob", () => {
    const parsed = jobspyBatchSchema.safeParse({
      jobs: [
        {
          title: "Backend Engineer",
          company: "Paystack",
          description: "Build reliable payment APIs across Africa using Node.js and PostgreSQL.",
          location: "Lagos, Nigeria",
          isRemote: false,
          salaryMin: 60000,
          salaryMax: 90000,
          applicationUrl: "https://boards.greenhouse.io/paystack/jobs/123",
          externalJobId: "in-991",
          site: "indeed",
          postedAt: "2026-12-01",
        },
      ],
    });

    assert.equal(parsed.success, true);
    if (parsed.success) {
      const normalized = normalizeJobSpyBatch(parsed.data.jobs);
      assert.equal(normalized.length, 1);
      assert.equal(normalized[0].atsPlatform, "GREENHOUSE");
      assert.equal(normalized[0].location, "Lagos, Nigeria");
      assert.equal(normalized[0].externalJobId, "jobspy:indeed:in-991");
      assert.equal(normalized[0].salaryMin, 60000);
    }
  });
});
