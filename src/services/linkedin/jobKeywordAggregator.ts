/**
 * Hunt Deck — Job Keyword Aggregator Service
 *
 * Implements PRD Module 12.4.1 Step 1:
 * - Aggregates top recurring skills and keywords across the user's matched
 *   `JobPosting` records in PostgreSQL.
 * - Falls back to `Profile.targetTitles` (and finally a sane default stack)
 *   when the user has no matched jobs yet.
 * - Produces a skills-gap report against the user's latest parsed resume.
 */

import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";

/** Default stack used when neither matched jobs nor target titles exist. */
export const DEFAULT_TARGET_KEYWORDS = [
  "TypeScript",
  "React",
  "Node.js",
  "PostgreSQL",
  "Distributed Systems",
  "AWS",
] as const;

export type KeywordCategory =
  | "Languages"
  | "Frameworks"
  | "Cloud"
  | "Architecture"
  | "Tools";

/** Extracted keyword with frequency and relevance score. */
export interface ExtractedKeyword {
  skill: string;
  category: KeywordCategory;
  /** Percentage of analyzed job descriptions that mention this skill. */
  marketFrequencyPercent: number;
  /** Raw number of analyzed documents that mention this skill. */
  occurrenceCount: number;
  /** 0–100 relevance score combining frequency and category weighting. */
  relevanceScore: number;
}

/** Aggregation result from job postings. */
export interface KeywordAggregationResult {
  topKeywords: ExtractedKeyword[];
  totalJobsAnalyzed: number;
  /** Where the keywords came from (useful for UI copy and debugging). */
  source: "matched_jobs" | "target_titles" | "default";
  skillsGapAnalysis: {
    coveredSkills: string[];
    missingSkills: string[];
    recommendation: string[];
  };
}

interface SkillCatalogEntry {
  label: string;
  category: KeywordCategory;
  aliases: string[];
}

/**
 * Lightweight deterministic skill catalog. Aliases are matched on word
 * boundaries so short tokens such as `go` do not match `good`.
 */
const SKILL_CATALOG: SkillCatalogEntry[] = [
  { label: "TypeScript", category: "Languages", aliases: ["typescript", "ts"] },
  { label: "JavaScript", category: "Languages", aliases: ["javascript", "js"] },
  { label: "Python", category: "Languages", aliases: ["python"] },
  { label: "Java", category: "Languages", aliases: ["java"] },
  { label: "Go", category: "Languages", aliases: ["golang"] },
  { label: "Rust", category: "Languages", aliases: ["rust"] },
  { label: "C#", category: "Languages", aliases: ["c#", "csharp"] },
  { label: "SQL", category: "Languages", aliases: ["sql"] },
  { label: "React", category: "Frameworks", aliases: ["react", "react.js", "reactjs"] },
  { label: "Next.js", category: "Frameworks", aliases: ["next.js", "nextjs"] },
  { label: "Angular", category: "Frameworks", aliases: ["angular"] },
  { label: "Vue", category: "Frameworks", aliases: ["vue", "vue.js", "vuejs"] },
  { label: "Node.js", category: "Frameworks", aliases: ["node.js", "nodejs"] },
  { label: "Express", category: "Frameworks", aliases: ["express", "express.js"] },
  { label: "Django", category: "Frameworks", aliases: ["django"] },
  { label: "Spring", category: "Frameworks", aliases: ["spring boot", "spring"] },
  { label: "GraphQL", category: "Frameworks", aliases: ["graphql"] },
  { label: "REST APIs", category: "Frameworks", aliases: ["rest api", "restful"] },
  { label: "AWS", category: "Cloud", aliases: ["aws", "amazon web services"] },
  { label: "Azure", category: "Cloud", aliases: ["azure"] },
  { label: "GCP", category: "Cloud", aliases: ["gcp", "google cloud"] },
  { label: "Docker", category: "Cloud", aliases: ["docker"] },
  { label: "Kubernetes", category: "Cloud", aliases: ["kubernetes", "k8s"] },
  { label: "PostgreSQL", category: "Cloud", aliases: ["postgresql", "postgres"] },
  { label: "MySQL", category: "Cloud", aliases: ["mysql"] },
  { label: "MongoDB", category: "Cloud", aliases: ["mongodb"] },
  { label: "Redis", category: "Cloud", aliases: ["redis"] },
  { label: "Elasticsearch", category: "Cloud", aliases: ["elasticsearch", "elastic search"] },
  { label: "Microservices", category: "Architecture", aliases: ["microservices", "micro-services"] },
  { label: "Distributed Systems", category: "Architecture", aliases: ["distributed systems", "distributed system"] },
  { label: "System Design", category: "Architecture", aliases: ["system design", "systems design", "architecture"] },
  { label: "Event-Driven Architecture", category: "Architecture", aliases: ["event-driven", "event driven", "kafka"] },
  { label: "CI/CD", category: "Tools", aliases: ["ci/cd", "continuous integration", "continuous delivery"] },
  { label: "Git", category: "Tools", aliases: ["git", "github", "gitlab"] },
  { label: "TDD", category: "Tools", aliases: ["tdd", "test-driven", "test driven"] },
  { label: "Agile", category: "Tools", aliases: ["agile", "scrum"] },
  { label: "Linux", category: "Tools", aliases: ["linux"] },
  { label: "Terraform", category: "Tools", aliases: ["terraform", "infrastructure as code"] },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Word-boundary alias match that tolerates punctuation-heavy aliases. */
function matchesAlias(haystack: string, alias: string): boolean {
  const pattern = new RegExp(
    `(^|[^a-z0-9+#.])${escapeRegExp(alias)}([^a-z0-9+#]|$)`,
    "i",
  );
  return pattern.test(haystack);
}

/**
 * Extracts catalog skill mentions from free text.
 * Returns a map of canonical skill label → occurrence count.
 */
export function extractSkillsFromText(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const haystack = text.toLowerCase();

  for (const entry of SKILL_CATALOG) {
    if (entry.aliases.some((alias) => matchesAlias(haystack, alias))) {
      counts.set(entry.label, (counts.get(entry.label) ?? 0) + 1);
    }
  }

  return counts;
}

/** Converts raw counts into ranked `ExtractedKeyword` records. */
export function toExtractedKeywords(
  counts: Map<string, number>,
  totalDocuments: number,
  limit = 20,
): ExtractedKeyword[] {
  const denominator = Math.max(totalDocuments, 1);
  const keywords: ExtractedKeyword[] = [];

  for (const [label, count] of counts) {
    const catalogEntry = SKILL_CATALOG.find((entry) => entry.label === label);
    const category = catalogEntry?.category ?? "Tools";
    const marketFrequencyPercent = Math.round((count / denominator) * 100);

    // Architecture and language keywords carry slightly more recruiter weight.
    const categoryBoost =
      category === "Architecture" || category === "Languages" ? 10 : 5;

    keywords.push({
      skill: label,
      category,
      marketFrequencyPercent,
      occurrenceCount: count,
      relevanceScore: Math.min(100, marketFrequencyPercent + categoryBoost),
    });
  }

  keywords.sort(
    (a, b) =>
      b.relevanceScore - a.relevanceScore ||
      b.occurrenceCount - a.occurrenceCount ||
      a.skill.localeCompare(b.skill),
  );

  return keywords.slice(0, limit);
}

/** Reads canonical skill names from the user's most recent parsed resume. */
export async function getUserSkillNames(userId: string): Promise<string[]> {
  const resume = await db.resume.findFirst({
    where: { userId },
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
    select: { parsedData: true },
  });

  if (!resume || resume.parsedData === null) return [];

  const parsed = resume.parsedData as unknown;
  const rawSkills =
    parsed && typeof parsed === "object" && "skills" in parsed
      ? (parsed as { skills?: unknown }).skills
      : undefined;

  if (!Array.isArray(rawSkills)) return [];

  return rawSkills
    .map((skill) => {
      if (typeof skill === "string") return skill.trim();
      if (skill && typeof skill === "object" && "name" in skill) {
        const name = (skill as { name?: unknown }).name;
        return typeof name === "string" ? name.trim() : "";
      }
      return "";
    })
    .filter((skill) => skill.length > 0);
}

function buildGapAnalysis(
  keywords: ExtractedKeyword[],
  userSkills: string[],
): KeywordAggregationResult["skillsGapAnalysis"] {
  const normalizedSkills = new Set(
    userSkills.map((skill) => skill.trim().toLowerCase()),
  );

  const coveredSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const keyword of keywords) {
    if (normalizedSkills.has(keyword.skill.toLowerCase())) {
      coveredSkills.push(keyword.skill);
    } else {
      missingSkills.push(keyword.skill);
    }
  }

  const recommendation: string[] = [];
  if (keywords.length === 0) {
    recommendation.push(
      "Import a LinkedIn PDF or run a job search to unlock market keyword analysis.",
    );
  } else if (missingSkills.length > 0) {
    recommendation.push(
      `Add ${Math.min(missingSkills.length, 3)} high-frequency skills to your profile: ${missingSkills
        .slice(0, 3)
        .join(", ")}.`,
    );
    recommendation.push(
      "Pin your three strongest matching skills to the top of the Skills section for recruiter search ranking.",
    );
  } else {
    recommendation.push(
      "Your profile covers every high-frequency keyword in your matched job set.",
    );
  }

  return { coveredSkills, missingSkills, recommendation };
}

/**
 * Aggregates top keywords from the user's matched `JobPosting` records.
 *
 * @param jobIds Optional specific job IDs to analyze. When omitted, the most
 *               recent postings are sampled.
 * @param userId Optional user ID used for target-title fallback and gap analysis.
 */
export async function aggregateJobKeywords(
  jobIds?: string[],
  userId?: string,
): Promise<KeywordAggregationResult> {
  const where: Prisma.JobPostingWhereInput = jobIds?.length
    ? { OR: jobIds.map((id) => ({ id })) }
    : {};

  const jobs = await db.jobPosting.findMany({
    where,
    select: { title: true, description: true },
    orderBy: { postedAt: "desc" },
    take: 100,
  });

  const counts = new Map<string, number>();
  for (const job of jobs) {
    const jobCounts = extractSkillsFromText(
      `${job.title} ${job.description ?? ""}`,
    );
    for (const [label, count] of jobCounts) {
      counts.set(label, (counts.get(label) ?? 0) + count);
    }
  }

  let source: KeywordAggregationResult["source"] = "matched_jobs";
  let topKeywords = toExtractedKeywords(counts, jobs.length);

  if (topKeywords.length === 0 && userId) {
    const profile = await db.profile.findUnique({
      where: { userId },
      select: { targetTitles: true, headline: true },
    });

    const titleText = [
      ...(profile?.targetTitles ?? []),
      profile?.headline ?? "",
    ]
      .filter(Boolean)
      .join(" ");

    const titleCounts = extractSkillsFromText(titleText);
    if (titleCounts.size > 0) {
      source = "target_titles";
      topKeywords = toExtractedKeywords(titleCounts, 1);
    }
  }

  if (topKeywords.length === 0) {
    source = "default";
    const defaultCounts = extractSkillsFromText(
      DEFAULT_TARGET_KEYWORDS.join(" "),
    );
    topKeywords = toExtractedKeywords(defaultCounts, 1);
  }

  const userSkills = userId ? await getUserSkillNames(userId) : [];

  return {
    topKeywords,
    totalJobsAnalyzed: jobs.length,
    source,
    skillsGapAnalysis: buildGapAnalysis(topKeywords, userSkills),
  };
}

/**
 * Resolves the target keyword list for LinkedIn scoring:
 * matched-job keywords → profile target titles → default stack.
 */
export async function resolveTargetKeywords(
  userId?: string,
  jobIds?: string[],
): Promise<{ keywords: string[]; source: KeywordAggregationResult["source"] }> {
  const aggregation = await aggregateJobKeywords(jobIds, userId);
  return {
    keywords: aggregation.topKeywords.map((keyword) => keyword.skill),
    source: aggregation.source,
  };
}

/** Market frequency (0–100) for a single skill across stored job postings. */
export async function getSkillMarketFrequency(
  skillName: string,
): Promise<number> {
  const [matching, total] = await Promise.all([
    db.jobPosting.count({
      where: {
        OR: [
          { title: { contains: skillName, mode: "insensitive" } },
          { description: { contains: skillName, mode: "insensitive" } },
        ],
      },
    }),
    db.jobPosting.count(),
  ]);

  if (total === 0) return 0;
  return Math.round((matching / total) * 100);
}

/** Top N aggregated keywords, ranked by relevance. */
export async function getTopKeywords(
  limit = 20,
): Promise<ExtractedKeyword[]> {
  const result = await aggregateJobKeywords();
  return result.topKeywords.slice(0, limit);
}
