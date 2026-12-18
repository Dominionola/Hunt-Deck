import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  classifyResumeFailure,
  resumeFailureMessage,
  type ResumeFailureCode,
  type ResumeProcessingStage,
} from "@/lib/resumeFailure";
import { resumeParsedDataSchema, type ResumeParsedData } from "@/lib/validations/resume";
import { resumeJobIdSchema } from "@/lib/validations/resumeJob";
import { isCloudflareResumeQueueEnabled } from "./cloudflareQueueClient";
import { isTransientResumeError } from "./resumeProcessor";
import type { TypedEmbedding } from "@/services/ai/cloudflareEmbeddingService";

const INLINE_RATE_LIMIT_PER_MINUTE = 15;

export interface InlineResumeDeps {
  checkRateLimit: (userId: string) => Promise<boolean>;
  findExistingResume: (
    resumeId: string,
    userId: string,
  ) => Promise<{ id: string; parsedData: unknown } | null>;
  parsePdfBuffer: (buffer: Buffer | Uint8Array) => Promise<{ text: string; pageCount: number }>;
  extractResumeEntities: (text: string) => Promise<ResumeParsedData>;
  hasR2Config: () => boolean;
  stageResumeForWorker: (userId: string, fileName: string, buffer: Buffer) => Promise<string>;
  hasEmbeddingConfig: () => boolean;
  generateEmbedding: (text: string) => Promise<TypedEmbedding>;
  persistResume: (input: {
    resumeId: string;
    userId: string;
    originalFileUrl: string;
    extractedText: string;
    parsedData: ResumeParsedData;
    embedding: TypedEmbedding | null;
  }) => Promise<void>;
}

export type InlineResumeOutcome =
  | {
      ok: true;
      status: 200;
      jobId: string;
      resumeId: string;
      parsedData: ResumeParsedData;
    }
  | {
      ok: false;
      status: 422 | 429 | 503;
      errorCode: ResumeFailureCode | "RATE_LIMITED";
      error: string;
    };

/**
 * Use inline processing when neither Cloudflare Queues nor Redis/BullMQ is configured
 * (e.g. serverless deployments on Cloudflare Workers Free plan).
 */
export function shouldProcessResumeInline(): boolean {
  if (process.env.RESUME_INLINE_PROCESSING === "1") return true;
  return !isCloudflareResumeQueueEnabled() && !process.env.REDIS_URL?.trim();
}

function hasPrivateR2Config(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim() &&
      !process.env.R2_PUBLIC_URL?.trim(),
  );
}

function hasCloudflareEmbeddingConfig(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_AI_API_TOKEN?.trim(),
  );
}

async function defaultCheckRateLimit(userId: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - 60_000);
  const recentCount = await db.resume.count({
    where: { userId, createdAt: { gt: cutoff } },
  });
  return recentCount < INLINE_RATE_LIMIT_PER_MINUTE;
}

async function defaultFindExistingResume(resumeId: string, userId: string) {
  return db.resume.findFirst({
    where: { id: resumeId, userId },
    select: { id: true, parsedData: true },
  });
}

async function defaultPersistResume(input: {
  resumeId: string;
  userId: string;
  originalFileUrl: string;
  extractedText: string;
  parsedData: ResumeParsedData;
  embedding: TypedEmbedding | null;
}): Promise<void> {
  await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${input.userId}, 0))`;
    const existing = await tx.resume.findUnique({
      where: { id: input.resumeId },
      select: { userId: true },
    });
    if (existing && existing.userId !== input.userId) {
      throw new Error("Resume ownership mismatch.");
    }
    const count = await tx.resume.count({ where: { userId: input.userId } });
    await tx.resume.upsert({
      where: { id: input.resumeId },
      create: {
        id: input.resumeId,
        userId: input.userId,
        title: "Resume.pdf",
        originalFileUrl: input.originalFileUrl,
        extractedText: input.extractedText,
        parsedData: input.parsedData,
        isPrimary: count === 0,
      },
      update: {
        extractedText: input.extractedText,
        parsedData: input.parsedData,
      },
    });
    if (input.embedding) {
      await tx.$executeRaw`UPDATE "resumes"
        SET "embedding1024" = ${JSON.stringify(input.embedding.vector)}::public.vector,
          "embeddingModel" = ${input.embedding.model},
          "embeddingVersion" = ${input.embedding.version},
          "contentHash" = ${input.embedding.contentHash},
          "embeddedAt" = NOW()
        WHERE "id" = ${input.resumeId} AND "userId" = ${input.userId}`;
    }
  });
}

const defaultDeps: InlineResumeDeps = {
  checkRateLimit: defaultCheckRateLimit,
  findExistingResume: defaultFindExistingResume,
  parsePdfBuffer: async (buffer) => (await import("@/services/parsing/resumeParser")).parsePdfBuffer(buffer),
  extractResumeEntities: async (text) => (await import("@/services/ai/resumeExtractor")).extractResumeEntities(text),
  hasR2Config: hasPrivateR2Config,
  stageResumeForWorker: async (userId, fileName, buffer) =>
    (await import("@/services/storage/r2Service")).stageResumeForWorker(userId, fileName, buffer),
  hasEmbeddingConfig: hasCloudflareEmbeddingConfig,
  generateEmbedding: async (text) =>
    (await import("@/services/ai/cloudflareEmbeddingService")).generateCandidateOrJobEmbedding(text),
  persistResume: defaultPersistResume,
};

/**
 * Process a validated PDF resume directly in the HTTP handler when no external
 * queue/worker backend is configured.
 */
export async function processInlineResume(
  input: { jobId: string; userId: string; fileName: string; buffer: Buffer },
  overrides?: Partial<InlineResumeDeps>,
): Promise<InlineResumeOutcome> {
  const deps: InlineResumeDeps = { ...defaultDeps, ...overrides };
  const jobId = resumeJobIdSchema.parse(input.jobId);
  const resumeId = `resume_${jobId}`;

  if (!(await deps.checkRateLimit(input.userId))) {
    return {
      ok: false,
      status: 429,
      errorCode: "RATE_LIMITED",
      error: "Too many uploads. Please try again later.",
    };
  }

  const existing = await deps.findExistingResume(resumeId, input.userId);
  if (existing) {
    const validated = resumeParsedDataSchema.safeParse(existing.parsedData);
    if (validated.success) {
      return {
        ok: true,
        status: 200,
        jobId,
        resumeId: existing.id,
        parsedData: validated.data,
      };
    }
  }

  let stage: ResumeProcessingStage = "parsing";
  try {
    const extraction = await deps.parsePdfBuffer(input.buffer);
    if (!extraction.text.trim()) {
      throw new Error("Resume has no extractable text.");
    }

    stage = "extraction";
    const parsedData = resumeParsedDataSchema.parse(
      await deps.extractResumeEntities(extraction.text),
    );

    let originalFileUrl = `inline://sha256/${jobId}`;
    if (deps.hasR2Config()) {
      try {
        const storageKey = await deps.stageResumeForWorker(
          input.userId,
          input.fileName,
          input.buffer,
        );
        const bucket = process.env.R2_BUCKET_NAME || "huntdeck-resumes-dev";
        originalFileUrl = `r2://${bucket}/${storageKey}`;
      } catch {
        // Inline mode already holds the parsed payload; keep non-public sha256 marker if R2 staging fails.
      }
    }

    let embedding: TypedEmbedding | null = null;
    if (deps.hasEmbeddingConfig()) {
      try {
        embedding = await deps.generateEmbedding(extraction.text);
      } catch {
        // Best-effort embedding in inline mode; resume record can still be saved for onboarding.
      }
    }

    stage = "persistence";
    await deps.persistResume({
      resumeId,
      userId: input.userId,
      originalFileUrl,
      extractedText: extraction.text,
      parsedData,
      embedding,
    });

    return {
      ok: true,
      status: 200,
      jobId,
      resumeId,
      parsedData,
    };
  } catch (error) {
    const code = classifyResumeFailure(stage, error);
    const httpStatus: 422 | 429 | 503 =
      code === "INVALID_PDF" || code === "MALICIOUS_INPUT_BLOCKED" ? 422 : code === "EXTRACTION_RATE_LIMITED" ? 429 : 503;
    const message =
      isTransientResumeError(error) && code !== "EXTRACTION_RATE_LIMITED"
        ? resumeFailureMessage("TEMPORARILY_UNAVAILABLE")
        : resumeFailureMessage(code);
    return {
      ok: false,
      status: httpStatus,
      errorCode: code,
      error: message,
    };
  }
}

export async function getInlineResumeStatus(
  jobId: string,
  userId: string,
): Promise<{ resumeId: string; parsedData: unknown } | null> {
  const validJobId = resumeJobIdSchema.parse(jobId);
  const resume = await db.resume.findFirst({
    where: { id: `resume_${validJobId}`, userId },
    select: { id: true, parsedData: true },
  });
  return resume ? { resumeId: resume.id, parsedData: resume.parsedData } : null;
}
