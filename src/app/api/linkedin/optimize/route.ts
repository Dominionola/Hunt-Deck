import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { generateLinkedInAssets } from "@/services/linkedin/linkedinAiGenerator";
import { analyzeSkillsGap } from "@/services/linkedin/skillsEndorsementAnalyzer";
import { aggregateJobKeywords } from "@/services/linkedin/jobKeywordAggregator";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { verifySameOrigin } from "@/lib/security/originCheck";

const experienceSchema = z.object({
  title: z.string(),
  company: z.string(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  bullets: z.array(z.string()).optional(),
  description: z.string().optional(),
});

const profileSchema = z.object({
  headline: z.string().max(500).optional(),
  about: z.string().max(20_000).optional(),
  location: z.string().max(200).optional(),
  industry: z.string().max(200).optional(),
  openToWork: z.boolean().optional(),
  skills: z
    .array(
      z.union([
        z.string(),
        z.object({
          name: z.string(),
          endorsementsCount: z.number().optional(),
        }),
      ]),
    )
    .optional(),
  experience: z.array(experienceSchema).optional(),
  education: z
    .array(
      z.object({
        school: z.string(),
        degree: z.string().optional(),
        fieldOfStudy: z.string().optional(),
      }),
    )
    .optional(),
  certifications: z
    .array(
      z.object({
        name: z.string(),
        authority: z.string().optional(),
      }),
    )
    .optional(),
});

const optimizeSchema = z.object({
  tone: z.enum(["modern_tech", "executive", "warm", "roaster"]).default("modern_tech"),
  targetRole: z.string().max(200).optional(),
  customContext: z
    .object({
      yearsOfExperience: z.number().min(0).max(60).optional(),
      targetIndustry: z.string().max(200).optional(),
      remotePreference: z.enum(["ONSITE", "REMOTE"]).optional(),
    })
    .optional(),
  // Legacy shape: the client may send the profile it is editing.
  profile: profileSchema.optional(),
});

const headers = { "Cache-Control": "no-store" };

const devRateWindow = new Map<string, number[]>();

function allowDevFallback(userId: string): boolean {
  if (process.env.NODE_ENV !== "development") return false;
  const now = Date.now();
  const recent = (devRateWindow.get(userId) ?? []).filter((ts) => now - ts < 60_000);
  if (recent.length >= 5) return false;
  recent.push(now);
  devRateWindow.set(userId, recent);
  return true;
}

async function allowAiRewrite(userId: string): Promise<boolean> {
  if (!process.env.REDIS_URL) return allowDevFallback(userId);
  const attempt = async () => {
    const { redis } = await import("@/lib/redis");
    const key = `huntdeck:linkedin-rewrite:${createHash("sha256").update(userId).digest("hex")}`;
    const admitted = await redis.eval(`
      local t = redis.call('TIME')
      local now = t[1] * 1000 + math.floor(t[2] / 1000)
      redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 60000)
      if redis.call('ZCARD', KEYS[1]) >= 5 then return 0 end
      redis.call('ZADD', KEYS[1], now, ARGV[1])
      redis.call('EXPIRE', KEYS[1], 65)
      return 1
    `, 1, key, randomUUID());
    return admitted === 1;
  };

  const deadline = AbortSignal.timeout(2000);
  return Promise.race([
    attempt().catch(() => allowDevFallback(userId)),
    new Promise<boolean>((resolve) =>
      deadline.addEventListener("abort", () => resolve(allowDevFallback(userId)), { once: true })
    ),
  ]);
}

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers },
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const validation = optimizeSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.format() },
        { status: 400, headers },
      );
    }

    const { tone, targetRole, profile } = validation.data;
    const [draft, aggregation] = await Promise.all([
      generateLinkedInAssets({
        parsedData: user.resumes?.[0]?.parsedData,
        tone,
        targetRole: targetRole || user.profile?.targetTitles?.[0],
        admitAi: () => allowAiRewrite(user.id),
      }),
      aggregateJobKeywords(undefined, user.id),
    ]);
    const { verifiedSkills, ...copyPack } = draft;
    const profileSkills = (profile?.skills ?? []).map((skill) => typeof skill === "string" ? skill : skill.name);
    const skillsReport = analyzeSkillsGap(profileSkills, verifiedSkills);

    return NextResponse.json({
      ...copyPack,
      skillsStrategy: {
        top3Pinned: skillsReport.top3RecommendedPinned,
        recommendedToAdd: skillsReport.skillsList
          .filter((skill) => skill.actionRequired === "ADD_TO_LINKEDIN")
          .map((skill) => skill.skill),
        endorsementTemplates: (profileSkills.length ? skillsReport.endorsementTemplates : []).map(
          (template) => ({
            relationship: template.relationship,
            message: template.message,
          }),
        ),
        coveragePercent: skillsReport.overallCoveragePercent,
      },
      targetKeywords: aggregation.topKeywords.slice(0, 6).map((keyword) => keyword.skill),
    }, { headers });
  } catch {
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers },
    );
  }
}
