import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { aggregateJobKeywords } from "@/services/linkedin/jobKeywordAggregator";
import { SAMPLE_LINKEDIN_PROFILE } from "@/services/linkedin/profileScorer";

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      if (entry && typeof entry === "object" && "name" in entry) {
        const name = (entry as { name?: unknown }).name;
        return typeof name === "string" ? name.trim() : "";
      }
      return "";
    })
    .filter((entry) => entry.length > 0);
}

interface ResumeExperience {
  title: string;
  company: string;
  bullets: string[];
  startDate?: string;
  endDate?: string;
}

function asExperience(value: unknown): ResumeExperience[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title : "";
    const company = typeof record.company === "string" ? record.company : "";
    if (!title && !company) return [];

    return [
      {
        title,
        company,
        bullets: asStringArray(record.bullets ?? record.highlights),
        ...(typeof record.startDate === "string"
          ? { startDate: record.startDate }
          : {}),
        ...(typeof record.endDate === "string"
          ? { endDate: record.endDate }
          : {}),
      },
    ];
  });
}

export async function GET() {
  try {
    const user = await getAuthenticatedUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const aggregation = await aggregateJobKeywords(undefined, user.id);
    const primaryResume = user.resumes?.[0];

    let resumePayload: {
      id: string;
      skills: string[];
      experience: ResumeExperience[];
      summary?: string;
    } | null = null;

    let linkedinUrl: string | null = null;
    if (primaryResume) {
      const parsed =
        primaryResume.parsedData && typeof primaryResume.parsedData === "object"
          ? (primaryResume.parsedData as Record<string, unknown>)
          : {};

      if (typeof parsed.linkedinUrl === "string" && parsed.linkedinUrl.trim().length > 0) {
        linkedinUrl = parsed.linkedinUrl.trim();
      }

      resumePayload = {
        id: primaryResume.id,
        skills: asStringArray(parsed.skills),
        experience: asExperience(parsed.experience),
        ...(typeof parsed.summary === "string"
          ? { summary: parsed.summary }
          : {}),
      };
    }

    return NextResponse.json(
      {
        user: {
          id: user.id,
          fullName: user.name ?? "",
          email: user.email,
          linkedinUrl,
        },
        profile: {
          headline: user.profile?.headline ?? null,
          targetTitles: user.profile?.targetTitles ?? [],
          preferredLocations: user.profile?.preferredLocations ?? [],
          remotePreference: user.profile?.remotePreference ?? "ANY",
        },
        resume: resumePayload,
        targetKeywords: aggregation.topKeywords.map((keyword) => ({
          keyword: keyword.skill,
          frequency: keyword.marketFrequencyPercent,
        })),
        keywordSource: aggregation.source,
        totalJobsAnalyzed: aggregation.totalJobsAnalyzed,
        skillsGapAnalysis: aggregation.skillsGapAnalysis,
        // Backward compatibility: the studio falls back to this demo profile
        // until the user imports a LinkedIn PDF.
        defaultProfile: SAMPLE_LINKEDIN_PROFILE,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Error fetching LinkedIn context:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
