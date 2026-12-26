import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractZohoPostingJobs } from "../../src/services/jobs/adapters/zohoAdapter";

function pageWith(jobs: unknown, inputId = "jobs"): string {
  const encoded = JSON.stringify(jobs)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&#34;");
  // Real Zoho pages put value before id on the hidden input; postings
  // live in #jobs, module shape in #moduleMeta (both orders occur).
  return `<html><input type="hidden" value="${encoded}" id="${inputId}"></html>`;
}

describe("extractZohoPostingJobs", () => {
  it("decodes the #moduleMeta payload and maps postings", () => {
    const html = pageWith([
      {
        id: "694909000008234003",
        Posting_Title: "Internal Control & Audit Manager",
        Job_Description: "Lead the design of internal controls.",
        Job_Requirement: "5+ years audit experience.",
        City: "Ikeja",
        State: "Lagos",
        Country: "Nigeria",
        Job_Type: "Full time",
        Date_Opened: "2026-11-23",
        Remote_Job: false,
        Publish: true,
      },
      { id: "2", Posting_Title: "Draft Role", Job_Description: "", Publish: false },
      { api_name: "Candidates", module_name: "Leads", id: "3" },
    ]);
    const jobs = extractZohoPostingJobs(html, "https://nomba.zohorecruit.com", "Nomba");
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]!.title, "Internal Control & Audit Manager");
    assert.equal(jobs[0]!.location, "Ikeja, Lagos, Nigeria");
    assert.equal(jobs[0]!.externalJobId, "694909000008234003");
    assert.match(jobs[0]!.applicationUrl, /^https:\/\/nomba\.zohorecruit\.com\/jobs\/Careers\/694909000008234003\//);
    assert.match(jobs[0]!.description, /Requirements:/);
  });

  it("returns [] when no moduleMeta payload exists", () => {
    assert.deepEqual(extractZohoPostingJobs("<html>nothing</html>", "https://x.zohorecruit.com", "X"), []);
  });
});
