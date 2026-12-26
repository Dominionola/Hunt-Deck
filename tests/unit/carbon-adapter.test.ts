import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchCarbonJobs, normalizeCarbonJob } from "../../src/services/jobs/adapters/carbonAdapter";

const sample = {
  id: "0d87b4ea-6896-4897-9503-8cb81c5cc728",
  title: "Senior Accountant",
  slug: "senior-accountant-mwdddje1",
  location: "Lagos, Nigeria",
  employment_type: "full_time",
  description: "We are looking for an experienced accountant.",
  responsibilities: "Own the close process.",
  requirements: "5+ years experience.",
  nice_to_haves: null,
  published_at: "2026-11-12T00:00:00.000Z",
  salary_range_min: null,
  salary_range_max: null,
  department: "Finance",
};

describe("normalizeCarbonJob", () => {
  it("maps a Carbon API posting to a RawIngestedJob", () => {
    const job = normalizeCarbonJob(sample);
    assert.ok(job);
    assert.equal(job.title, "Senior Accountant");
    assert.equal(job.company, "Carbon");
    assert.equal(job.location, "Lagos, Nigeria");
    assert.equal(job.applicationUrl, "https://careers.getcarbon.co/careers/senior-accountant-mwdddje1");
    assert.equal(job.externalJobId, sample.id);
    assert.equal(job.atsPlatform, "OTHER");
    assert.match(job.description, /Responsibilities:/);
    assert.match(job.description, /Requirements:/);
  });

  it("rejects unusable entries", () => {
    assert.equal(normalizeCarbonJob({}), null);
    assert.equal(normalizeCarbonJob({ ...sample, slug: "../evil" }), null);
    assert.equal(normalizeCarbonJob({ ...sample, title: "   " }), null);
    assert.equal(normalizeCarbonJob("nope"), null);
  });
});

describe("fetchCarbonJobs", () => {
  it("fetches, validates, dedupes, and skips invalid entries", async () => {
    const fetcher = async () =>
      Response.json({ jobs: [sample, sample, { bad: true }, { ...sample, id: "2", slug: "b-role", title: "B Role" }] });
    const jobs = await fetchCarbonJobs(fetcher as typeof fetch);
    assert.equal(jobs.length, 2);
    assert.deepEqual(jobs.map((j) => j.title), ["Senior Accountant", "B Role"]);
  });

  it("fails closed on a malformed payload", async () => {
    const fetcher = async () => Response.json({ nope: [] });
    await assert.rejects(fetchCarbonJobs(fetcher as typeof fetch));
  });
});
