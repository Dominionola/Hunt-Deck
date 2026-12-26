import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchWpJobs } from "../../src/services/jobs/adapters/wpAdapter";

function mockFetcher() {
  return (async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/wp-json/wp/v2/types")) {
      return Response.json({
        post: { slug: "post", taxonomies: [] },
        jobs: { slug: "jobs", taxonomies: ["job_country", "job_type"] },
      });
    }
    if (url.includes("/wp-json/wp/v2/job_country")) {
      return Response.json([{ id: 231, name: "Nigeria" }, { id: 217, name: "Sierra Leone" }]);
    }
    if (url.includes("/wp-json/wp/v2/jobs?")) {
      const page = Number(/[?&]page=(\d+)/.exec(url)?.[1] ?? 1);
      if (page > 1) return new Response(JSON.stringify({ code: "rest_post_invalid_page_number" }), { status: 400 });
      // A full page of 25 so the adapter requests page 2 (and must treat
      // WP's 400 invalid-page response as end-of-list, not a failure).
      return Response.json(
        Array.from({ length: 25 }, (_, i) => ({
          id: 11 + i, date: "2026-12-01T00:00:00", link: `https://example.com/jobs/analyst-${11 + i}/`,
          title: { rendered: "Process Analyst&#8211; Nigeria" },
          content: { rendered: "<p>Drive efficiency.</p>" },
          job_country: [231], job_type: [215],
        }))
      );
    }
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
}

describe("fetchWpJobs", () => {
  it("discovers the jobs post type and resolves taxonomy locations", async () => {
    const jobs = await fetchWpJobs("https://example.com/careers", "Watu", mockFetcher());
    assert.equal(jobs.length, 25);
    assert.equal(jobs[0]!.title, "Process Analyst– Nigeria");
    assert.equal(jobs[0]!.location, "Nigeria");
    assert.equal(jobs[0]!.externalJobId, "jobs:11");
    assert.equal(jobs[0]!.applicationUrl, "https://example.com/jobs/analyst-11/");
    assert.match(jobs[0]!.description, /Drive efficiency/);
  });

  it("fails closed when no job-like post type exists", async () => {
    const fetcher = (async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/wp-json/wp/v2/types")) return Response.json({ post: { slug: "post" } });
      return new Response("nope", { status: 404 });
    }) as typeof fetch;
    await assert.rejects(fetchWpJobs("https://example.com", "Co", fetcher));
  });
});
