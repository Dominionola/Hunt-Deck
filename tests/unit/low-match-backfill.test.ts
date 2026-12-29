import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBackfillOwnerId,
  LOW_MATCH_THRESHOLD,
  runLowMatchBackfillForUser,
} from "../../src/services/jobs/lowMatchBackfill";
import type { SendTransactionalEmailInput } from "../../src/services/email/resendAdapter";
import type { RawIngestedJob } from "../../src/services/jobs/adapters/types";

function makeJob(overrides: Partial<RawIngestedJob>): RawIngestedJob {
  return {
    title: "Graphic Designer",
    company: "Studio Alpha",
    description: "Create brand identity, typography, Adobe Photoshop, Illustrator, and Figma layouts.",
    location: "Remote",
    remoteType: "REMOTE_ONLY",
    atsPlatform: "OTHER",
    applicationUrl: "https://jobs.example.com/graphic-designer",
    sourceUrl: "https://jobs.example.com/graphic-designer",
    externalJobId: "ext:1",
    ...overrides,
  };
}

describe("lowMatchBackfill", () => {
  it("builds a Resend-safe ownerId with no colons", () => {
    const ownerId = buildBackfillOwnerId("user:abc/123");
    assert.match(ownerId, /^[a-zA-Z0-9_-]+$/);
    assert.equal(ownerId, "backfill_user_abc_123");
  });

  it("skips ingest and email when existing compatible jobs meet threshold", async () => {
    let fetched = false;
    let persisted = false;
    let emailed = false;

    const result = await runLowMatchBackfillForUser(
      {
        userId: "user_1",
        email: "maya@example.com",
        name: "Maya Lin",
        targetTitles: ["Graphic Designer"],
        skills: ["Figma", "Illustrator"],
        preferredRemote: "ANY",
      },
      {
        countCompatibleJobs: async () => LOW_MATCH_THRESHOLD,
        fetchRemotive: async () => {
          fetched = true;
          return { provider: "remotive", totalAvailable: 0, nextCursor: null, hasMore: false, items: [] };
        },
        fetchJobicy: async () => {
          fetched = true;
          return { provider: "jobicy", fetched: 0, selected: 0, invalid: 0, totalAvailable: 0, nextCursor: null, jobs: [] };
        },
        fetchHimalayas: async () => {
          fetched = true;
          return { provider: "himalayas", fetched: 0, selected: 0, invalid: 0, totalAvailable: 0, nextCursor: null, jobs: [] };
        },
        persistJob: async () => {
          persisted = true;
          return { id: "j1", embedded: true, created: true };
        },
        isEmailConfigured: () => true,
        sendEmail: async () => {
          emailed = true;
          return { id: "email_1", attempts: 1 };
        },
      }
    );

    assert.equal(result.triggered, false);
    assert.equal(result.reason, "threshold_met");
    assert.equal(fetched, false);
    assert.equal(persisted, false);
    assert.equal(emailed, false);
  });

  it("ingests relevant roles, filters out unrelated jobs, and sends welcome email when below threshold", async () => {
    const persistedTitles: string[] = [];
    const sentEmails: SendTransactionalEmailInput[] = [];

    const graphicJob = makeJob({
      title: "Senior Graphic Designer",
      company: "Figma Studio",
      applicationUrl: "https://jobs.example.com/senior-graphic-designer",
      externalJobId: "remotive:1",
    });
    const brandJob = makeJob({
      title: "Brand & Visual Designer",
      company: "Notion Creative",
      applicationUrl: "https://jobs.example.com/brand-designer",
      externalJobId: "jobicy:2",
    });
    const unrelatedJob = makeJob({
      title: "Food Distribution Logistics Supervisor",
      company: "Unilever Food",
      description: "Manage warehouse trucks and cold-chain food distribution.",
      applicationUrl: "https://jobs.example.com/food-logistics",
      externalJobId: "himalayas:3",
    });

    const result = await runLowMatchBackfillForUser(
      {
        userId: "user_maya_1",
        email: "maya@example.com",
        name: "Maya <script>alert(1)</script> Lin",
        targetTitles: ["Graphic Designer", "Brand Designer"],
        skills: ["Figma", "Adobe Illustrator", "Typography"],
        preferredRemote: "ANY",
      },
      {
        countCompatibleJobs: async () => 1,
        fetchRemotive: async () => ({
          provider: "remotive",
          totalAvailable: 1,
          nextCursor: null,
          hasMore: false,
          items: [graphicJob as never],
        }),
        fetchJobicy: async () => ({
          provider: "jobicy",
          fetched: 1,
          selected: 1,
          invalid: 0,
          totalAvailable: 1,
          nextCursor: null,
          jobs: [brandJob as never],
        }),
        fetchHimalayas: async () => ({
          provider: "himalayas",
          fetched: 1,
          selected: 1,
          invalid: 0,
          totalAvailable: 1,
          nextCursor: null,
          jobs: [unrelatedJob as never],
        }),
        persistJob: async (job) => {
          persistedTitles.push(job.title);
          return { id: `id_${persistedTitles.length}`, embedded: true, created: true };
        },
        isEmailConfigured: () => true,
        sendEmail: async (payload) => {
          sentEmails.push(payload);
          return { id: "re_123", attempts: 1 };
        },
        now: () => new Date("2026-04-20T10:00:00.000Z"),
        appBaseUrl: "https://huntdeck.app",
      }
    );

    assert.equal(result.triggered, true);
    assert.equal(result.existingCount, 1);
    assert.equal(result.ingestedCount, 2);
    assert.equal(result.emailed, true);
    assert.deepEqual(persistedTitles.sort(), ["Brand & Visual Designer", "Senior Graphic Designer"]);
    assert.equal(sentEmails.length, 1);

    const email = sentEmails[0];
    assert.match(email.ownerId, /^[a-zA-Z0-9_-]+$/);
    assert.equal(email.to, "maya@example.com");
    assert.equal(email.idempotencyKey, "onboarding_backfill:user_maya_1:2026-04-20");
    assert.equal(email.headers?.["List-Unsubscribe"], "<https://huntdeck.app/dashboard/settings>");
    assert.ok(email.html.includes("Thank you for signing up to Hunt Deck"));
    assert.ok(email.html.includes("Senior Graphic Designer"));
    assert.ok(!email.html.includes("<script>"));
    assert.ok(!email.html.includes("Food Distribution"));
  });

  it("fails gracefully without throwing when upstream feeds or email fail", async () => {
    const result = await runLowMatchBackfillForUser(
      {
        userId: "user_err",
        email: "err@example.com",
        targetTitles: ["Graphic Designer"],
      },
      {
        countCompatibleJobs: async () => {
          throw new Error("db timeout");
        },
        fetchRemotive: async () => {
          throw new Error("upstream 503");
        },
        fetchJobicy: async () => ({
          provider: "jobicy",
          fetched: 1,
          selected: 1,
          invalid: 0,
          totalAvailable: 1,
          nextCursor: null,
          jobs: [makeJob({ title: "Graphic Designer" }) as never],
        }),
        fetchHimalayas: async () => {
          throw new Error("network error");
        },
        persistJob: async () => ({ id: "j1", embedded: true, created: true }),
        isEmailConfigured: () => true,
        sendEmail: async () => {
          throw new Error("resend error");
        },
      }
    );

    assert.equal(result.triggered, true);
    assert.equal(result.ingestedCount, 1);
    assert.equal(result.emailed, false);
  });
});
