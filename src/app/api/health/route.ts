import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { checkServiceHealth } from "@/lib/serviceHealth";
import { Queue } from "bullmq";
import { RESUME_QUEUE, redisConnectionOptions } from "@/services/queue/resumeQueue";

// Fresh BullMQ connection per request: a shared Queue opened in an earlier
// Workers request is cancelled with that request's I/O context (same socket
// lifecycle issue as the pg pool in src/lib/db.ts), which made this probe
// flap. BullMQ's own connection handling also copes with workerd sockets
// better than a bare ioredis client.
async function pingRedis() {
  const queue = new Queue(RESUME_QUEUE, { connection: redisConnectionOptions() });
  queue.on("error", () => {});
  try {
    await queue.getJobCounts("wait", "active");
  } finally {
    await queue.close().catch(() => {});
  }
}

export async function GET() {
  const timestamp = new Date().toISOString();
  const health = await checkServiceHealth({
    database: () => db.$queryRaw`SELECT 1`,
    redis: pingRedis,
  });

  return NextResponse.json({
    status: health.healthy ? "healthy" : "degraded",
    environment: process.env.NODE_ENV,
    timestamp,
    services: {
      database: health.database,
      redis: health.redis,
    },
  }, { status: health.healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
