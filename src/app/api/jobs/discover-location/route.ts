import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { redis } from "@/lib/redis";
import { discoverAndScrapeCareerPages } from "@/services/jobs/careerDiscoveryService";

const headers = { "Cache-Control": "no-store" };

const discoverLocationSchema = z
  .object({
    location: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[a-zA-Z0-9\s,.\-()/]+$/),
  })
  .strict();

const ipBuckets = new Map<string, number[]>();
const locationCooldownMemory = new Map<string, number>();

function getClientIpHash(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for") ?? request.headers.get("cf-connecting-ip") ?? "anon";
  const rawIp = fwd.split(",")[0]?.trim() || "anon";
  return createHash("sha256").update(rawIp).digest("hex").slice(0, 20);
}

async function allowIpRequest(ipHash: string, maxPerMinute = 4): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - 60_000;
  try {
    if (redis.status === "ready") {
      const key = `huntdeck:ratelimit:discover-loc:${ipHash}`;
      const tx = redis.multi();
      tx.zremrangebyscore(key, 0, windowStart);
      tx.zcard(key);
      tx.zadd(key, String(now), `${now}:${Math.random()}`);
      tx.pexpire(key, 60_000);
      const res = await tx.exec();
      return Number(res?.[1]?.[1] ?? 0) < maxPerMinute;
    }
  } catch {
    // Fallback to memory bucket
  }
  const recent = (ipBuckets.get(ipHash) ?? []).filter((ts) => ts > windowStart);
  if (recent.length >= maxPerMinute) {
    ipBuckets.set(ipHash, recent);
    return false;
  }
  recent.push(now);
  ipBuckets.set(ipHash, recent);
  return true;
}

async function acquireLocationCooldown(locationKey: string, ttlSeconds = 21600): Promise<boolean> {
  try {
    if (redis.status === "ready") {
      const res = await redis.set(
        `huntdeck:loc-discovery:cooldown:${locationKey}`,
        "1",
        "EX",
        ttlSeconds,
        "NX"
      );
      return res === "OK";
    }
  } catch {
    // Fallback to memory cooldown
  }
  const now = Date.now();
  const expiresAt = locationCooldownMemory.get(locationKey) ?? 0;
  if (expiresAt > now) return false;
  locationCooldownMemory.set(locationKey, now + ttlSeconds * 1000);
  return true;
}

/**
 * User-interaction trigger: when a visitor/user switches to a new location with sparse
 * local coverage, discovers & scrapes up to 3 new company career pages for that location
 * under strict per-IP rate limits and a 6-hour per-location cooldown.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
  }

  const allowed = await allowIpRequest(getClientIpHash(request));
  if (!allowed) {
    return NextResponse.json({ skipped: true, reason: "rate_limited" }, { status: 429, headers });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 1024) {
      return NextResponse.json({ error: "Request too large." }, { status: 413, headers });
    }
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  }

  const parsed = discoverLocationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid location parameter." }, { status: 400, headers });
  }

  const location = parsed.data.location;
  const searchToken = location.split(",")[0]?.trim() || location;
  const locHash = createHash("sha256").update(searchToken.toLowerCase()).digest("hex").slice(0, 16);

  try {
    const existingLocalCount = await db.jobPosting.count({
      where: {
        location: { contains: searchToken, mode: "insensitive" },
      },
    });
    if (existingLocalCount >= 12) {
      return NextResponse.json(
        { skipped: true, reason: "already_stocked", existingLocalCount, saved: 0 },
        { headers }
      );
    }

    const acquired = await acquireLocationCooldown(locHash);
    if (!acquired) {
      return NextResponse.json(
        { skipped: true, reason: "cooldown_active", saved: 0 },
        { headers }
      );
    }

    const result = await discoverAndScrapeCareerPages({
      location,
      maxSites: 3,
      maxJobsPerSite: 10,
      autoSchedule: true,
    });

    return NextResponse.json(
      {
        skipped: false,
        location,
        probed: result.probed,
        saved: result.saved,
        sitesCount: result.sites.length,
      },
      { headers }
    );
  } catch {
    return NextResponse.json({ skipped: true, reason: "unavailable", saved: 0 }, { headers });
  }
}
