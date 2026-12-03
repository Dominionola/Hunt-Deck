import { extractTechStack } from "./techStackExtractor";

export interface SupplementalMatchContext {
  resumeKeywords: string[];
  targetTitles: string[];
  preferredRemote: string;
}

/** Extracts normalized skill and role keywords from a user's parsed resume JSON. */
export function extractResumeKeywords(parsedData: unknown): string[] {
  if (!parsedData || typeof parsedData !== "object") return [];
  const data = parsedData as Record<string, unknown>;
  const collected = new Set<string>();

  const addToken = (val: unknown) => {
    if (typeof val !== "string") return;
    const cleaned = val.trim().toLowerCase();
    if (cleaned.length >= 2) collected.add(cleaned);
  };

  if (Array.isArray(data.skills)) {
    for (const s of data.skills) {
      if (typeof s === "string") addToken(s);
      else if (s && typeof s === "object") {
        const rec = s as Record<string, unknown>;
        addToken(rec.name);
        if (Array.isArray(rec.items)) rec.items.forEach(addToken);
      }
    }
  }

  if (Array.isArray(data.experience)) {
    for (const exp of data.experience) {
      if (exp && typeof exp === "object") {
        const title = (exp as Record<string, unknown>).title;
        if (typeof title === "string") {
          title
            .toLowerCase()
            .split(/[^a-z0-9+#.]+/)
            .filter((t) => t.length >= 3)
            .forEach(addToken);
        }
      }
    }
  }

  return [...collected].slice(0, 80);
}

/** Computes an estimated 25-95% profile match score for non-vector external listings. */
export function scoreExternalJobFit(
  job: {
    title: string;
    description?: string | null;
    techStack?: string[];
    remoteType: string;
  },
  context: SupplementalMatchContext
): { score: number; matchesTargetRole: boolean } {
  const titleLower = job.title.toLowerCase();
  const description = job.description ?? "";
  const stack =
    job.techStack && job.techStack.length > 0
      ? job.techStack
      : extractTechStack(job.title, description);
  const haystack = `${titleLower} ${description.toLowerCase()} ${stack.join(" ").toLowerCase()}`;

  // 1. Target role title alignment (0 - 35 pts)
  let titleScore = 0;
  let matchesTargetRole = false;
  for (const target of context.targetTitles) {
    const cleanTarget = target.trim().toLowerCase();
    if (!cleanTarget) continue;
    if (titleLower.includes(cleanTarget)) {
      titleScore = 35;
      matchesTargetRole = true;
      break;
    }
    const tokens = cleanTarget.split(/\s+/).filter((t) => t.length >= 3);
    if (tokens.length > 0) {
      const hits = tokens.filter((t) => titleLower.includes(t)).length;
      const ratio = hits / tokens.length;
      if (ratio >= 0.5) {
        matchesTargetRole = true;
        titleScore = Math.max(titleScore, Math.round(ratio * 30));
      }
    }
  }

  // 2. Resume skill / keyword overlap (0 - 45 pts)
  let skillScore = 20;
  if (context.resumeKeywords.length > 0) {
    const matchedKeywords = context.resumeKeywords.filter((kw) => haystack.includes(kw));
    const stackMatched = stack.filter((tag) =>
      context.resumeKeywords.some((kw) => kw === tag.toLowerCase() || tag.toLowerCase().includes(kw))
    );
    const totalHits = Math.max(matchedKeywords.length, stackMatched.length * 2);
    skillScore = Math.min(45, 15 + totalHits * 6);
  }

  // 3. Work arrangement alignment (0 - 10 pts)
  const arrangementBonus =
    context.preferredRemote === "ANY" || context.preferredRemote === job.remoteType ? 10 : 0;

  const raw = Math.min(95, Math.max(25, 10 + titleScore + skillScore + arrangementBonus));
  return { score: raw, matchesTargetRole };
}

/** Ranks all sources strictly by compatibility score descending, with ATS tie-breaker. */
export function interleaveAndRankFeed<
  T extends { semanticSimilarity?: number | null; isExternalFeed?: boolean; sourceName?: string }
>(items: T[]): T[] {
  const isAts = (item: T) => !item.isExternalFeed && !item.sourceName;
  return [...items].sort((a, b) => {
    const scoreDiff = (b.semanticSimilarity ?? 0) - (a.semanticSimilarity ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return Number(isAts(b)) - Number(isAts(a));
  });
}
