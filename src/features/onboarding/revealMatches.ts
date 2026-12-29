import type { CompatibilityFactor } from "@/components/application/compatibility-rating/compatibility-rating";
import type { SkillItem, TopMatchCard } from "@/lib/validations/onboarding";
import type { ResumeParsedData } from "@/lib/validations/resume";
import { calculateCandidateFit } from "@/services/matching/fitScoreEngine";

export interface LiveJobListingDto {
  id: string;
  title: string;
  company: string;
  location: string | null;
  remoteType: string;
  atsPlatform: string;
  applicationUrl: string;
  postedAt: string;
  salaryMin: number | null;
  salaryMax: number | null;
  companySummary?: string | null;
  techStack?: string[];
  semanticSimilarity?: number | null;
  matchesTargetRole?: boolean;
}

export interface LiveRevealMatchCard extends TopMatchCard {
  factors: CompatibilityFactor[];
  applicationUrl?: string;
  companySummary?: string | null;
  scoreSource: "semantic" | "heuristic";
  matchesTargetRole?: boolean;
}

export interface LoadRevealMatchesParams {
  candidateSkills?: SkillItem[];
  parsedResume?: ResumeParsedData;
  targetTitles?: string[];
  preferredLocations?: string[];
  minSalary?: number;
  workArrangement?: string;
  isScratchMode?: boolean;
  fetcher?: typeof fetch;
}

export interface LoadRevealMatchesResult {
  matches: LiveRevealMatchCard[];
  source: "personalized" | "catalog" | "broad_catalog" | "empty";
}

function formatAtsPlatform(platform: string): string {
  switch (platform.toUpperCase()) {
    case "GREENHOUSE":
      return "Greenhouse";
    case "LEVER":
      return "Lever";
    case "ASHBY":
      return "Ashby";
    case "WORKABLE":
      return "Workable";
    case "SMARTRECRUITERS":
      return "SmartRecruiters";
    case "RECRUITEE":
      return "Recruitee";
    case "WORKDAY":
      return "Workday";
    case "GETRO":
      return "Getro";
    case "CONSIDER":
      return "Consider";
    default:
      return "Direct ATS";
  }
}

export function formatJobCompensation(salaryMin: number | null, salaryMax: number | null): string {
  const fmt = (val: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(val);

  if (salaryMin && salaryMax && salaryMax >= salaryMin) {
    return `${fmt(salaryMin)} – ${fmt(salaryMax)}`;
  }
  if (salaryMin) return `${fmt(salaryMin)}+`;
  if (salaryMax) return `Up to ${fmt(salaryMax)}`;
  return "Compensation unlisted";
}

function isSafeHttpUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function buildCandidateProfileForFit(
  candidateSkills?: SkillItem[],
  parsedResume?: ResumeParsedData
): ResumeParsedData {
  const verifiedSkills =
    candidateSkills && candidateSkills.length > 0
      ? candidateSkills.filter((s) => s.isVerified).map((s) => s.name)
      : parsedResume?.skills ?? [];

  return {
    ...parsedResume,
    fullName: parsedResume?.fullName || "",
    skills: verifiedSkills,
    experience: parsedResume?.experience || [],
    education: parsedResume?.education || [],
    projects: parsedResume?.projects || [],
  };
}

export function mapLiveJobsToRevealCards(
  jobs: LiveJobListingDto[],
  candidateProfile: ResumeParsedData
): LiveRevealMatchCard[] {
  return jobs
    .map((job) => {
      const requiredSkills = Array.isArray(job.techStack) ? job.techStack : [];
      const fit = calculateCandidateFit(candidateProfile, {
        title: job.title,
        description: [job.title, job.companySummary ?? "", requiredSkills.join(", ")].join(" "),
        location: job.location || job.remoteType,
        requiredSkills,
      });

      const hasSemantic =
        typeof job.semanticSimilarity === "number" && Number.isFinite(job.semanticSimilarity);
      const overallScore = hasSemantic
        ? Math.max(0, Math.min(100, Math.round(job.semanticSimilarity!)))
        : fit.overallScore;

      return {
        id: job.id,
        companyName: job.company,
        roleTitle: job.title,
        fitScore: overallScore,
        location: job.location || (job.remoteType === "REMOTE_ONLY" ? "Remote" : "Location flexible"),
        compensationRange: formatJobCompensation(job.salaryMin, job.salaryMax),
        atsSource: formatAtsPlatform(job.atsPlatform),
        verifiedSkillsMetCount: fit.matchingKeywords.length,
        totalSkillsRequiredCount: requiredSkills.length,
        matchedSkillsSample: fit.matchingKeywords.slice(0, 4),
        applicationUrl: isSafeHttpUrl(job.applicationUrl),
        companySummary: job.companySummary ?? null,
        scoreSource: hasSemantic ? ("semantic" as const) : ("heuristic" as const),
        matchesTargetRole: job.matchesTargetRole,
        factors: [
          { label: "Skills", value: fit.skillsScore, weight: "40%" },
          { label: "Experience", value: fit.experienceScore, weight: "30%" },
          { label: "Title", value: fit.titleScore, weight: "20%" },
          { label: "Location", value: fit.locationScore, weight: "10%" },
        ],
      };
    })
    .sort((a, b) => b.fitScore - a.fitScore)
    .slice(0, 3);
}

export function buildRevealQueryParams(params: {
  targetTitles?: string[];
  preferredLocations?: string[];
  minSalary?: number;
  workArrangement?: string;
  limit?: number;
}): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set("limit", String(params.limit ?? 3));

  const titles = (params.targetTitles ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 10);
  if (titles.length > 0) qs.set("titles", titles.join(","));

  const locations = (params.preferredLocations ?? []).map((l) => l.trim()).filter(Boolean).slice(0, 10);
  if (locations.length > 0) qs.set("locations", locations.join(","));

  if (params.workArrangement && params.workArrangement !== "ANY") {
    const normalizedArrangement =
      params.workArrangement === "REMOTE" ? "REMOTE_ONLY" : params.workArrangement;
    qs.set("remoteType", normalizedArrangement);
  }

  if (typeof params.minSalary === "number" && params.minSalary > 0) {
    qs.set("minSalary", String(Math.round(params.minSalary)));
  }

  return qs;
}

export async function loadLiveRevealMatches(
  params: LoadRevealMatchesParams
): Promise<LoadRevealMatchesResult> {
  const fetcher = params.fetcher ?? fetch;
  const candidateProfile = buildCandidateProfileForFit(params.candidateSkills, params.parsedResume);
  const fullQs = buildRevealQueryParams({
    targetTitles: params.targetTitles,
    preferredLocations: params.preferredLocations,
    minSalary: params.minSalary,
    workArrangement: params.workArrangement,
    limit: 6,
  });
  const hasSecondaryFilters = Boolean(
    (params.preferredLocations && params.preferredLocations.length > 0) ||
    (params.workArrangement && params.workArrangement !== "ANY") ||
    (typeof params.minSalary === "number" && params.minSalary > 0)
  );
  const titlesOnlyQs =
    params.targetTitles && params.targetTitles.length > 0
      ? buildRevealQueryParams({ targetTitles: params.targetTitles, limit: 6 })
      : null;

  if (!params.isScratchMode) {
    // 1. Strict personalized vector match with all preferences
    const matchRes = await fetcher(`/api/jobs/matches?${fullQs.toString()}`, { cache: "no-store" });
    let personalizationReady = false;
    if (matchRes.ok) {
      const matchJson = (await matchRes.json().catch(() => null)) as {
        personalization?: string;
        items?: LiveJobListingDto[];
      } | null;
      personalizationReady = matchJson?.personalization === "ready";
      if (personalizationReady && Array.isArray(matchJson?.items) && matchJson.items.length > 0) {
        return {
          matches: mapLiveJobsToRevealCards(matchJson.items, candidateProfile),
          source: "personalized",
        };
      }
    }

    // 2. Relax location/remote/salary filters while keeping title + vector ranking
    if (personalizationReady && hasSecondaryFilters && titlesOnlyQs) {
      const relaxedTitleRes = await fetcher(`/api/jobs/matches?${titlesOnlyQs.toString()}`, { cache: "no-store" });
      if (relaxedTitleRes.ok) {
        const relaxedJson = (await relaxedTitleRes.json().catch(() => null)) as {
          personalization?: string;
          items?: LiveJobListingDto[];
        } | null;
        if (relaxedJson?.personalization === "ready" && Array.isArray(relaxedJson.items) && relaxedJson.items.length > 0) {
          return {
            matches: mapLiveJobsToRevealCards(relaxedJson.items, candidateProfile),
            source: "personalized",
          };
        }
      }
    }

    // 3. Semantic-only vector fallback (keeps resume relevance, drops hard filters)
    if (personalizationReady) {
      const semanticOnlyRes = await fetcher("/api/jobs/matches?limit=6&minSimilarity=45", { cache: "no-store" });
      if (semanticOnlyRes.ok) {
        const semanticJson = (await semanticOnlyRes.json().catch(() => null)) as {
          personalization?: string;
          items?: LiveJobListingDto[];
        } | null;
        if (semanticJson?.personalization === "ready" && Array.isArray(semanticJson.items) && semanticJson.items.length > 0) {
          return {
            matches: mapLiveJobsToRevealCards(semanticJson.items, candidateProfile),
            source: "personalized",
          };
        }
      }
    }
  }

  // 4. Strict catalog query
  const filteredRes = await fetcher(`/api/jobs?${fullQs.toString()}`, { cache: "no-store" });
  if (filteredRes.ok) {
    const filteredJson = (await filteredRes.json().catch(() => null)) as {
      items?: LiveJobListingDto[];
    } | null;
    if (Array.isArray(filteredJson?.items) && filteredJson.items.length > 0) {
      return {
        matches: mapLiveJobsToRevealCards(filteredJson.items, candidateProfile),
        source: "catalog",
      };
    }
  }

  // 5. Titles-only catalog fallback (e.g. finds Remote Graphic Designer when Hybrid had 0)
  if (hasSecondaryFilters && titlesOnlyQs) {
    const titleCatalogRes = await fetcher(`/api/jobs?${titlesOnlyQs.toString()}`, { cache: "no-store" });
    if (titleCatalogRes.ok) {
      const titleCatalogJson = (await titleCatalogRes.json().catch(() => null)) as {
        items?: LiveJobListingDto[];
      } | null;
      if (Array.isArray(titleCatalogJson?.items) && titleCatalogJson.items.length > 0) {
        return {
          matches: mapLiveJobsToRevealCards(titleCatalogJson.items, candidateProfile),
          source: "catalog",
        };
      }
    }
  }

  // 6. Broad catalog fallback — only keep genuinely relevant roles (never dump unrelated newest jobs)
  const broadRes = await fetcher("/api/jobs?limit=6", { cache: "no-store" });
  if (!broadRes.ok) {
    throw new Error("Unable to load live opportunities right now.");
  }
  const broadJson = (await broadRes.json().catch(() => null)) as {
    items?: LiveJobListingDto[];
  } | null;
  if (Array.isArray(broadJson?.items) && broadJson.items.length > 0) {
    const scored = mapLiveJobsToRevealCards(broadJson.items, candidateProfile).filter(
      (card) => card.verifiedSkillsMetCount > 0 || card.fitScore >= 45
    );
    if (scored.length > 0) {
      return {
        matches: scored,
        source: "broad_catalog",
      };
    }
  }

  return { matches: [], source: "empty" };
}
