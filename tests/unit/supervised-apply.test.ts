import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  supervisedApplyReportSchema,
  supervisedApplyRequestSchema,
} from "../../src/lib/validations/supervisedApply";
import { buildSupervisedApplyGoal } from "../../src/services/apply/tinyfishApplyService";

describe("supervisedApply validations", () => {
  it("validates supervised apply request and report schemas", () => {
    const req = supervisedApplyRequestSchema.safeParse({
      applicationId: "app_123",
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/1",
      company: "Acme",
      role: "Frontend Engineer",
    });
    assert.equal(req.success, true);

    const report = supervisedApplyReportSchema.safeParse({
      status: "NEEDS_INPUT",
      fieldsFilled: ["Full Name", "Email"],
      unansweredQuestions: ["Are you authorized to work in Nigeria?"],
      verificationRequired: false,
      summary: "Filled 2 standard fields; 1 screening question needs your input.",
      portalUrl: "https://boards.greenhouse.io/acme/jobs/1",
      ranAt: new Date().toISOString(),
    });
    assert.equal(report.success, true);
  });
});

describe("buildSupervisedApplyGoal", () => {
  it("includes strict anti-CAPTCHA and human-gate instructions", () => {
    const goal = buildSupervisedApplyGoal({
      applicationUrl: "https://boards.greenhouse.io/acme/jobs/1",
      company: "Acme",
      role: "Frontend Engineer",
      candidate: {
        fullName: "Ada Lovelace",
        email: "ada@example.com",
      },
    });
    assert.ok(goal.includes("Ada Lovelace"));
    assert.ok(goal.includes("Do NOT solve or bypass any CAPTCHA"));
    assert.ok(goal.includes("unansweredQuestions"));
  });
});
