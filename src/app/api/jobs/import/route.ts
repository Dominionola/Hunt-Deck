import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { importJobRequestSchema } from "@/lib/validations/customJobImport";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import {
  ExternalJobFetchError,
  fetchAndExtractExternalJob,
} from "@/services/jobs/externalJobExtractor";
import { persistIngestedJob } from "@/services/jobs/persistJob";

const headers = { "Cache-Control": "no-store" };
const fallbackBuckets = new Map<string, number[]>();

async function allowUserImport(userId: string, maxPerMinute = 20): Promise<boolean> {
  const hash = createHash("sha256").update(userId).digest("hex").slice(0, 24);
  const now = Date.now();
  const windowStart = now - 60_000;

  try {
    if (redis.status === "ready") {
      const key = `huntdeck:ratelimit:job-import:${hash}`;
      const tx = redis.multi();
      tx.zremrangebyscore(key, 0, windowStart);
      tx.zcard(key);
      tx.zadd(key, String(now), `${now}:${Math.random()}`);
      tx.pexpire(key, 60_000);
      const res = await tx.exec();
      const count = Number(res?.[1]?.[1] ?? 0);
      return count < maxPerMinute;
    }
  } catch {
    // Fall back to in-memory window when Redis is offline
  }

  const recent = (fallbackBuckets.get(hash) ?? []).filter((ts) => ts > windowStart);
  if (recent.length >= maxPerMinute) {
    fallbackBuckets.set(hash, recent);
    return false;
  }
  recent.push(now);
  fallbackBuckets.set(hash, recent);
  return true;
}

/** Previews or imports any external job URL / pasted description into the tailoring workspace. */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });
  }

  if (!(await allowUserImport(user.id))) {
    return NextResponse.json(
      { error: "Too many import requests. Please wait a moment." },
      { status: 429, headers }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers });
  }

  const parsed = importJobRequestSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Invalid job import payload.";
    return NextResponse.json({ error: firstIssue }, { status: 400, headers });
  }

  if (parsed.data.action === "preview") {
    try {
      const extracted = await fetchAndExtractExternalJob(parsed.data.url);
      return NextResponse.json({ success: true, extracted }, { headers });
    } catch (error) {
      if (error instanceof ExternalJobFetchError) {
        return NextResponse.json({ error: error.message }, { status: error.status, headers });
      }
      return NextResponse.json(
        { error: "Could not preview that URL. Paste the job description below instead." },
        { status: 422, headers }
      );
    }
  }

  const { url, title, company, location, remoteType, description } = parsed.data;
  const fallbackHash = createHash("sha256")
    .update(`${user.id}:${company}:${title}:${description.slice(0, 500)}`)
    .digest("hex")
    .slice(0, 16);
  const applicationUrl = url && url.length > 0 ? url : `https://huntdeck.app/custom-job/${fallbackHash}`;

  try {
    const saved = await persistIngestedJob({
      title,
      company,
      description,
      location: location && location.length > 0 ? location : undefined,
      remoteType,
      atsPlatform: "OTHER",
      applicationUrl,
      postedAt: new Date(),
    });
    return NextResponse.json({ success: true, jobId: saved.id }, { headers });
  } catch (error) {
    console.error("[job-import] Failed to persist job:", error);
    return NextResponse.json(
      { error: "Could not save this job right now. Please try again." },
      { status: 503, headers }
    );
  }
}
