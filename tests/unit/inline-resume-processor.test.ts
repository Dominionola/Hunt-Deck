import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  processInlineResume,
  shouldProcessResumeInline,
  type InlineResumeDeps,
} from "../../src/services/queue/inlineResumeProcessor";
import type { ResumeParsedData } from "../../src/lib/validations/resume";

const syntheticParsed: ResumeParsedData = {
  fullName: "Jordan Taylor",
  email: "jordan@example.test",
  phone: "",
  location: "Remote",
  summary: "Backend systems engineer.",
  skills: ["TypeScript", "PostgreSQL"],
  experience: [
    {
      company: "Example Labs",
      title: "Senior Engineer",
      location: "Remote",
      startDate: "2022-01",
      endDate: "",
      isCurrent: true,
      bullets: ["Built low-latency APIs"],
    },
  ],
  education: [
    {
      institution: "State University",
      degree: "B.S.",
      fieldOfStudy: "Computer Science",
      graduationYear: "2019",
    },
  ],
  projects: [],
};

const sampleJobId = "a".repeat(64);
const sampleBuffer = Buffer.from("%PDF-1.4\nsynthetic resume bytes");

describe("Inline serverless resume fallback", () => {
  it("activates only when both Cloudflare Queues and REDIS_URL are unset", () => {
    const prevBackend = process.env.RESUME_QUEUE_BACKEND;
    const prevRedis = process.env.REDIS_URL;
    try {
      delete process.env.RESUME_QUEUE_BACKEND;
      delete process.env.REDIS_URL;
      assert.equal(shouldProcessResumeInline(), true);

      process.env.REDIS_URL = "redis://localhost:6379";
      assert.equal(shouldProcessResumeInline(), false);

      delete process.env.REDIS_URL;
      process.env.RESUME_QUEUE_BACKEND = "cloudflare";
      assert.equal(shouldProcessResumeInline(), false);
    } finally {
      if (prevBackend === undefined) delete process.env.RESUME_QUEUE_BACKEND;
      else process.env.RESUME_QUEUE_BACKEND = prevBackend;
      if (prevRedis === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevRedis;
    }
  });

  it("completes inline processing without R2 or embeddings configured", async () => {
    const persistedCalls: Array<Parameters<InlineResumeDeps["persistResume"]>[0]> = [];
    const outcome = await processInlineResume(
      { jobId: sampleJobId, userId: "user_1", fileName: "private-name.pdf", buffer: sampleBuffer },
      {
        checkRateLimit: async () => true,
        findExistingResume: async () => null,
        parsePdfBuffer: async () => ({ text: "Jordan Taylor TypeScript PostgreSQL", pageCount: 1 }),
        extractResumeEntities: async () => syntheticParsed,
        hasR2Config: () => false,
        hasEmbeddingConfig: () => false,
        persistResume: async (input) => {
          persistedCalls.push(input);
        },
      },
    );

    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.status, 200);
    assert.equal(outcome.resumeId, `resume_${sampleJobId}`);
    assert.equal(outcome.parsedData.fullName, "Jordan Taylor");
    assert.equal(persistedCalls[0]?.originalFileUrl, `inline://sha256/${sampleJobId}`);
    assert.equal(persistedCalls[0]?.embedding, null);
  });

  it("stages to private R2 and stores embedding when configured", async () => {
    const persistedCalls: Array<Parameters<InlineResumeDeps["persistResume"]>[0]> = [];
    const prevBucket = process.env.R2_BUCKET_NAME;
    process.env.R2_BUCKET_NAME = "huntdeck-resumes-dev";
    try {
      const outcome = await processInlineResume(
        { jobId: sampleJobId, userId: "user_1", fileName: "resume.pdf", buffer: sampleBuffer },
        {
          checkRateLimit: async () => true,
          findExistingResume: async () => null,
          parsePdfBuffer: async () => ({ text: "Jordan Taylor TypeScript PostgreSQL", pageCount: 1 }),
          extractResumeEntities: async () => syntheticParsed,
          hasR2Config: () => true,
          stageResumeForWorker: async () => `resumes/user_1/${sampleJobId}.pdf`,
          hasEmbeddingConfig: () => true,
          generateEmbedding: async () => ({
            model: "@cf/baai/bge-m3",
            version: "1.0",
            dimensions: 1024,
            contentHash: "b".repeat(64),
            vector: Array(1024).fill(0.01),
            embeddedAt: new Date().toISOString(),
          }),
          persistResume: async (input) => {
            persistedCalls.push(input);
          },
        },
      );

      assert.equal(outcome.ok, true);
      assert.equal(
        persistedCalls[0]?.originalFileUrl,
        `r2://huntdeck-resumes-dev/resumes/user_1/${sampleJobId}.pdf`,
      );
      assert.equal(persistedCalls[0]?.embedding?.dimensions, 1024);
    } finally {
      if (prevBucket === undefined) delete process.env.R2_BUCKET_NAME;
      else process.env.R2_BUCKET_NAME = prevBucket;
    }
  });

  it("returns cached parsed resume idempotently without calling parser or extractor", async () => {
    let parseCalled = false;
    const outcome = await processInlineResume(
      { jobId: sampleJobId, userId: "user_1", fileName: "resume.pdf", buffer: sampleBuffer },
      {
        checkRateLimit: async () => true,
        findExistingResume: async () => ({
          id: `resume_${sampleJobId}`,
          parsedData: syntheticParsed,
        }),
        parsePdfBuffer: async () => {
          parseCalled = true;
          return { text: "unused", pageCount: 1 };
        },
      },
    );

    assert.equal(outcome.ok, true);
    assert.equal(parseCalled, false);
  });

  it("returns sanitized errors for rate limits, empty PDFs, and missing extractor config", async () => {
    const rateLimited = await processInlineResume(
      { jobId: sampleJobId, userId: "user_1", fileName: "resume.pdf", buffer: sampleBuffer },
      { checkRateLimit: async () => false },
    );
    assert.equal(rateLimited.ok, false);
    if (!rateLimited.ok) assert.equal(rateLimited.status, 429);

    const emptyPdf = await processInlineResume(
      { jobId: sampleJobId, userId: "user_1", fileName: "resume.pdf", buffer: sampleBuffer },
      {
        checkRateLimit: async () => true,
        findExistingResume: async () => null,
        parsePdfBuffer: async () => ({ text: "   ", pageCount: 1 }),
      },
    );
    assert.equal(emptyPdf.ok, false);
    if (!emptyPdf.ok) {
      assert.equal(emptyPdf.status, 422);
      assert.equal(emptyPdf.errorCode, "INVALID_PDF");
    }

    const unconfigured = await processInlineResume(
      { jobId: sampleJobId, userId: "user_1", fileName: "resume.pdf", buffer: sampleBuffer },
      {
        checkRateLimit: async () => true,
        findExistingResume: async () => null,
        parsePdfBuffer: async () => ({ text: "SENSITIVE_RESUME_CANARY", pageCount: 1 }),
        extractResumeEntities: async () => {
          throw new Error("Resume extraction is not configured. Set GROQ_API_KEY.");
        },
      },
    );
    assert.equal(unconfigured.ok, false);
    if (!unconfigured.ok) {
      assert.equal(unconfigured.status, 503);
      assert.equal(unconfigured.errorCode, "EXTRACTION_CONFIGURATION");
      assert.equal(unconfigured.error.includes("GROQ_API_KEY"), false);
      assert.equal(unconfigured.error.includes("SENSITIVE_RESUME_CANARY"), false);
    }
  });
});
