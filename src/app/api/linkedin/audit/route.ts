import { NextResponse } from "next/server";
import { z } from "zod";
import {
  auditLinkedInProfile,
  type RawLinkedInProfile,
} from "@/services/linkedin/profileScorer";
import { resolveTargetKeywords } from "@/services/linkedin/jobKeywordAggregator";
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
  customUrl: z.string().max(300).optional(),
  openToWork: z.boolean().optional(),
  hasFeatured: z.boolean().optional(),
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
  projects: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

const auditSchema = profileSchema.extend({
  // Legacy nested shape kept for backward compatibility with earlier clients.
  profile: profileSchema.optional(),
  targetKeywords: z.array(z.string().min(1)).max(30).optional(),
});

function normalizeProfile(
  input: z.infer<typeof profileSchema> | undefined,
): Partial<RawLinkedInProfile> {
  if (!input) return {};

  const normalized: Partial<RawLinkedInProfile> = {};

  if (input.headline !== undefined) normalized.headline = input.headline;
  if (input.about !== undefined) normalized.about = input.about;
  if (input.location !== undefined) normalized.location = input.location;
  if (input.industry !== undefined) normalized.industry = input.industry;
  if (input.customUrl !== undefined) normalized.customUrl = input.customUrl;
  if (input.openToWork !== undefined) normalized.openToWork = input.openToWork;
  if (input.hasFeatured !== undefined) normalized.hasFeatured = input.hasFeatured;
  if (input.skills !== undefined) {
    normalized.skills = input.skills.map((skill) =>
      typeof skill === "string" ? { name: skill } : skill,
    );
  }
  if (input.experience !== undefined) normalized.experience = input.experience;
  if (input.education !== undefined) normalized.education = input.education;
  if (input.certifications !== undefined) {
    normalized.certifications = input.certifications;
  }
  if (input.projects !== undefined) {
    normalized.projects = input.projects;
  }

  return normalized;
}

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const validation = auditSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validation.error.format() },
        { status: 400 },
      );
    }

    const { profile, targetKeywords, ...topLevel } = validation.data;

    // Nested `profile` wins over top-level fields for backward compatibility.
    // `normalizeProfile` only emits defined keys, so the spread cannot clobber
    // top-level values with `undefined`.
    const mergedProfile: RawLinkedInProfile = {
      ...normalizeProfile(topLevel),
      ...normalizeProfile(profile),
    };

    let keywords = targetKeywords;
    let keywordSource: string = "request";
    if (!keywords || keywords.length === 0) {
      const resolved = await resolveTargetKeywords(user.id);
      keywords = resolved.keywords;
      keywordSource = resolved.source;
    }

    const audit = auditLinkedInProfile(mergedProfile, keywords);

    return NextResponse.json({ ...audit, keywordSource });
  } catch (error) {
    console.error("Error running LinkedIn audit:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
