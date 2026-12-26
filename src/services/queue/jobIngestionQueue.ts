import { createHash } from "node:crypto";
import { Queue, type JobsOptions } from "bullmq";
import { redisConnectionOptions } from "./resumeQueue";
import { ingestionJobSchema, ingestionRequestSchema, type IngestionJob, type IngestionCounts } from "@/lib/validations/jobIngestion";
import { freehireIngestionJobSchema, type FreehireIngestionJob } from "@/lib/validations/freehire";
import { careerPageIngestionJobSchema, type CareerPageIngestionJob } from "@/lib/validations/careerPage";

export const JOB_INGESTION_QUEUE = "job-ingestion-v1";
export type AnyJobIngestionPayload = IngestionJob | FreehireIngestionJob | CareerPageIngestionJob;

let queue: Queue<AnyJobIngestionPayload, IngestionCounts> | undefined;
// Per-request producer: in Cloudflare Workers a TCP socket opened in one
// request is cancelled with that request's I/O context (see src/lib/db.ts),
// so a module-level Queue singleton flaps between requests. Creating and
// closing a Queue per enqueue keeps the socket inside the current request.
async function addJob(name: string, data: AnyJobIngestionPayload, opts: JobsOptions) {
  const producer = new Queue<AnyJobIngestionPayload, IngestionCounts>(JOB_INGESTION_QUEUE, {
    connection: redisConnectionOptions(),
  });
  producer.on("error", () => {});
  try {
    return await producer.add(name, data, opts);
  } finally {
    await producer.close().catch(() => {});
  }
}

export function getJobIngestionQueue() {
  if (!queue) {
    queue = new Queue<AnyJobIngestionPayload, IngestionCounts>(JOB_INGESTION_QUEUE, {
      connection: redisConnectionOptions(),
    });
    queue.on("error", () => {});
  }
  return queue;
}

export async function enqueueJobIngestion(input: IngestionJob, now = Date.now()) {
  const parsed = ingestionJobSchema.parse(input);
  if (parsed.scheduleId) throw new Error("Scheduled jobs require a schedule slot.");
  const { sources } = ingestionRequestSchema.parse({ sources: parsed.sources });
  const data = { userId: parsed.userId, sources };
  const jobId = createHash("sha256").update(JSON.stringify(data)).update(String(Math.floor(now / 600000))).digest("hex");
  return addJob("ingest", data, {
    jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    keepLogs: 3,
    removeOnComplete: { age: 86400, count: 100 },
    removeOnFail: { age: 86400, count: 100 },
  });
}

export async function enqueueFreehireIngestion(input: FreehireIngestionJob, now = Date.now()) {
  const data = freehireIngestionJobSchema.parse(input);
  const jobId = createHash("sha256")
    .update("freehire:")
    .update(JSON.stringify(data))
    .update(String(Math.floor(now / 600000)))
    .digest("hex");
  return addJob("ingest-freehire", data, {
    jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    keepLogs: 3,
    removeOnComplete: { age: 86400, count: 100 },
    removeOnFail: { age: 86400, count: 100 },
  });
}

export async function enqueueCareerPageIngestion(input: CareerPageIngestionJob, now = Date.now()) {
  const data = careerPageIngestionJobSchema.parse(input);
  if (data.scheduleId) throw new Error("Scheduled career page jobs require a schedule slot.");
  const jobId = createHash("sha256")
    .update("career-page:")
    .update(JSON.stringify({ url: data.url, maxJobs: data.maxJobs, followDetailPages: data.followDetailPages }))
    .update(String(Math.floor(now / 600000)))
    .digest("hex");
  return addJob("ingest-career-page", data, {
    jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    keepLogs: 3,
    removeOnComplete: { age: 86400, count: 100 },
    removeOnFail: { age: 86400, count: 100 },
  });
}

export async function enqueueScheduledCareerPageIngestion(
  input: CareerPageIngestionJob & { scheduleId: string },
  dueAt: Date
) {
  const data = careerPageIngestionJobSchema.parse(input);
  if (!data.scheduleId || !Number.isFinite(dueAt.getTime())) {
    throw new Error("Invalid schedule slot.");
  }
  const jobId = scheduledIngestionJobId(data.scheduleId, dueAt);
  return addJob("ingest-career-page", data, {
    jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    keepLogs: 3,
    removeOnComplete: { age: 604800, count: 1000 },
    removeOnFail: { age: 604800, count: 1000 },
  });
}

export function scheduledIngestionJobId(scheduleId: string, dueAt: Date) {
  if (!Number.isFinite(dueAt.getTime())) throw new Error("Invalid schedule slot.");
  return createHash("sha256").update(JSON.stringify([scheduleId, dueAt.toISOString()])).digest("hex");
}

export async function enqueueScheduledIngestion(input: IngestionJob & { scheduleId: string }, dueAt: Date) {
  const parsed = ingestionJobSchema.parse(input);
  if (!parsed.scheduleId || parsed.sources.length !== 1 || !Number.isFinite(dueAt.getTime())) {
    throw new Error("Invalid schedule slot.");
  }
  const jobId = scheduledIngestionJobId(parsed.scheduleId, dueAt);
  return addJob("ingest", parsed, {
    jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    keepLogs: 3,
    removeOnComplete: { age: 604800, count: 1000 },
    removeOnFail: { age: 604800, count: 1000 },
  });
}

export async function closeJobIngestionQueue() {
  const current = queue;
  queue = undefined;
  await current?.close();
}
