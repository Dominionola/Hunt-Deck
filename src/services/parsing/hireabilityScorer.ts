import type { ExperienceItem, ResumeParsedData } from "@/lib/validations/resume";

export type HireabilityRankTier =
  | "Interview-Ready"
  | "Competitive"
  | "Needs Polish"
  | "Needs Rework";

export interface HireabilityFix {
  id: string;
  category: "impact" | "bullets" | "summary" | "conciseness" | "projects";
  title: string;
  detail: string;
  potentialGain: number;
}

export interface WeakBulletFlag {
  roleIndex: number;
  bulletIndex: number;
  company: string;
  roleTitle: string;
  bullet: string;
  reason: string;
}

export interface HireabilityDimensions {
  quantifiedImpact: number;   // 30%
  bulletStrength: number;     // 20%
  roleAndProjectDepth: number;// 20%
  concisenessAndFocus: number;// 15%
  summaryAndStructure: number;// 15%
}

export interface HireabilityReport {
  overallScore: number; // 0 - 100
  rankTier: HireabilityRankTier;
  isOptimal: boolean;
  estimatedYearsExperience: number;
  recommendedPageCount: 1 | 2;
  quantifiedBullets: number;
  totalBullets: number;
  dimensions: HireabilityDimensions;
  topFixes: HireabilityFix[];
  weakBullets: WeakBulletFlag[];
}

const QUANTIFIED_METRIC_REGEX =
  /\d+%|\$\d+|\d+\s*(?:x|k|m|ms|s|sec|mins?|hrs?|hours?|days?|weeks?|months?)\b|\b\d+\s+(?:[a-z0-9-]+\s+){0,3}(?:users?|engineers?|clients?|customers?|requests?|endpoints?|routes?|services?|containers?|tables?|pages?|stores?|components?|pipelines?|stages?|commands?|integrations?|models?|tests?|apis?|assets?|modules?|apps?|applications?|websites?|workflows?|tools?)\b|\b\d+-(?:service|tier|stage|step|phase|pass|dimension|page|module|component|endpoint|command|container|app|table)\b|\b\d{2,}\b/i;

const WEAK_PHRASE_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /\bguided\b[\w\s]{0,20}\bproject\b|\b(tutorial|coursework|class\s+project|assignment)\b/i,
    reason: "Sounds like a tutorial or coursework instead of production engineering.",
  },
  {
    regex: /\b(on\s+a\s+freelance\s+basis|various\s+projects|responsible\s+for|duties\s+included)\b/i,
    reason: "Too vague — specify scope, deliverables, and client outcomes.",
  },
  {
    regex: /\b(helped\s+with|assisted\s+with|worked\s+on|participated\s+in)\b/i,
    reason: "Passive phrasing — lead with what you built, owned, or improved.",
  },
];

const STRONG_ACTION_VERB_REGEX =
  /^(Architected|Built|Engineered|Designed|Developed|Led|Launched|Shipped|Delivered|Optimized|Reduced|Increased|Scaled|Automated|Streamlined|Implemented|Created|Migrated|Integrated|Deployed|Configured|Refactored|Established|Spearheaded|Accelerated|Managed|Maintained|Containerized|Orchestrated|Provisioned|Collaborated|Coordinated|Added|Tested|Validated|Secured|Resolved|Structured|Consolidated|Modernized|Standardized|Eliminated|Cut)\b/i;

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function parseYearMonth(raw?: string, isCurrent?: boolean): number | null {
  if (isCurrent) {
    const now = new Date();
    return now.getFullYear() * 12 + now.getMonth();
  }
  if (!raw) return null;
  const clean = raw.trim();
  if (/^(present|current|now)$/i.test(clean)) {
    const now = new Date();
    return now.getFullYear() * 12 + now.getMonth();
  }

  // "Month YYYY"
  const monthYear = clean.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (monthYear) {
    const m = MONTH_MAP[monthYear[1].toLowerCase()];
    const y = Number(monthYear[2]);
    if (m !== undefined && Number.isFinite(y)) return y * 12 + m;
  }

  // "MM/YYYY"
  const slash = clean.match(/^(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const m = Math.max(0, Math.min(11, Number(slash[1]) - 1));
    const y = Number(slash[2]);
    if (Number.isFinite(y)) return y * 12 + m;
  }

  // "YYYY"
  const yearOnly = clean.match(/^(\d{4})$/);
  if (yearOnly) {
    return Number(yearOnly[1]) * 12;
  }

  return null;
}

/**
 * Computes non-overlapping years of experience from actual role date spans.
 * Prevents concurrent internships/freelance roles from inflating total YOE.
 */
export function calculateTotalExperienceYears(experience: ExperienceItem[]): number {
  if (!experience || experience.length === 0) return 0;

  const intervals: Array<[number, number]> = [];
  for (const exp of experience) {
    const start = parseYearMonth(exp.startDate, false);
    const end = parseYearMonth(exp.endDate, exp.isCurrent);
    if (start !== null && end !== null && end >= start) {
      intervals.push([start, Math.max(start + 1, end)]);
    } else if (start !== null) {
      intervals.push([start, start + 6]);
    }
  }

  if (intervals.length === 0) {
    return Math.round(experience.length * 10) / 10;
  }

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    const last = merged[merged.length - 1];
    if (s <= last[1]) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const totalMonths = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return Math.round((totalMonths / 12) * 10) / 10;
}

export function isBulletQuantified(bullet: string): boolean {
  return QUANTIFIED_METRIC_REGEX.test(bullet);
}

export function countQuantifiedBullets(parsedData: ResumeParsedData): {
  quantifiedBullets: number;
  totalBullets: number;
} {
  let totalBullets = 0;
  let quantifiedBullets = 0;
  for (const exp of parsedData.experience ?? []) {
    if (exp.hidden) continue;
    for (const bullet of exp.bullets ?? []) {
      totalBullets += 1;
      if (isBulletQuantified(bullet)) {
        quantifiedBullets += 1;
      }
    }
  }
  return { quantifiedBullets, totalBullets };
}

/**
 * Evaluates human-recruiter hireability and interview-readiness (0-100),
 * separate from ATS parser readability.
 */
export function evaluateResumeHireability(parsedData: ResumeParsedData): HireabilityReport {
  const allExperience = parsedData.experience ?? [];
  const experience = allExperience.filter((e) => !e.hidden);
  const allProjects = parsedData.projects ?? [];
  const projects = allProjects.filter((p) => !p.hidden);
  const skills = parsedData.skills ?? [];
  const summary = (parsedData.summary ?? "").trim();

  const estimatedYearsExperience = calculateTotalExperienceYears(allExperience);
  const recommendedPageCount: 1 | 2 = estimatedYearsExperience >= 5 ? 2 : 1;

  const { quantifiedBullets, totalBullets } = countQuantifiedBullets(parsedData);

  // 1. Quantified Impact (30%): target >= 65% of bullets having metrics/outcomes
  const quantifiedRatio = totalBullets > 0 ? quantifiedBullets / totalBullets : 0;
  const quantifiedImpact = totalBullets > 0
    ? Math.min(100, Math.round((quantifiedRatio / 0.65) * 100))
    : 20;

  // 2. Bullet & Verb Strength (20%)
  const weakBullets: WeakBulletFlag[] = [];
  let strongVerbCount = 0;

  // Preserve original index in parsedData.experience so callers never mismatch after filtering hidden roles
  const visibleExperience = allExperience
    .map((exp, originalIndex) => ({ exp, originalIndex }))
    .filter(({ exp }) => !exp.hidden);

  visibleExperience.forEach(({ exp, originalIndex }) => {
    (exp.bullets ?? []).forEach((bullet, bulletIndex) => {
      const trimmed = bullet.trim();
      if (STRONG_ACTION_VERB_REGEX.test(trimmed)) {
        strongVerbCount += 1;
      }

      const matchedWeak = WEAK_PHRASE_PATTERNS.find((p) => p.regex.test(trimmed));
      if (matchedWeak) {
        weakBullets.push({
          roleIndex: originalIndex,
          bulletIndex,
          company: exp.company,
          roleTitle: exp.title,
          bullet: trimmed,
          reason: matchedWeak.reason,
        });
      } else if (trimmed.length < 42) {
        weakBullets.push({
          roleIndex: originalIndex,
          bulletIndex,
          company: exp.company,
          roleTitle: exp.title,
          bullet: trimmed,
          reason: "Too brief — expand using Action Verb + Task + Metric/Result.",
        });
      } else if (!isBulletQuantified(trimmed)) {
        weakBullets.push({
          roleIndex: originalIndex,
          bulletIndex,
          company: exp.company,
          roleTitle: exp.title,
          bullet: trimmed,
          reason: "Missing measurable outcome (scale, latency, cost, or user impact).",
        });
      }
    });
  });

  const actionVerbScore = totalBullets > 0 ? (strongVerbCount / totalBullets) * 100 : 40;
  const severeWeakCount = weakBullets.filter(
    (w) => !w.reason.startsWith("Missing measurable outcome")
  ).length;
  const bulletStrength = Math.max(
    15,
    Math.min(100, Math.round(actionVerbScore - severeWeakCount * 12))
  );

  // 3. Role & Project Depth (20%)
  const oneBulletRoles = experience.filter((e) => (e.bullets ?? []).length <= 1).length;
  const quantifiedProjects = projects.filter((p) => isBulletQuantified(p.description)).length;
  let roleAndProjectDepth = 85;
  roleAndProjectDepth -= oneBulletRoles * 10;
  if (projects.length > 0 && quantifiedProjects === 0) {
    roleAndProjectDepth -= 15;
  } else if (quantifiedProjects >= 2) {
    roleAndProjectDepth += 15;
  }
  if (experience.length === 0) {
    roleAndProjectDepth -= 40;
  }
  roleAndProjectDepth = Math.max(20, Math.min(100, roleAndProjectDepth));

  // 4. Conciseness & Focus (15%)
  let concisenessAndFocus = 100;
  const hasJuniorSkillQualifier = skills.some((s) =>
    /\b(fundamentals|basics|beginner|familiar\s+with)\b/i.test(s)
  );
  if (hasJuniorSkillQualifier) {
    concisenessAndFocus -= 15;
  }
  if (recommendedPageCount === 1 && (experience.length > 5 || totalBullets + projects.length * 2 > 22)) {
    concisenessAndFocus -= 25;
  }
  if (skills.length > 35) {
    concisenessAndFocus -= 10;
  }
  concisenessAndFocus = Math.max(25, Math.min(100, concisenessAndFocus));

  // 5. Summary & Structure (15%)
  let summaryAndStructure = 45;
  if (summary.length >= 80) {
    summaryAndStructure = isBulletQuantified(summary) ? 100 : 68;
  }

  const overallScore = Math.round(
    quantifiedImpact * 0.3 +
      bulletStrength * 0.2 +
      roleAndProjectDepth * 0.2 +
      concisenessAndFocus * 0.15 +
      summaryAndStructure * 0.15
  );

  let rankTier: HireabilityRankTier = "Needs Rework";
  if (overallScore >= 85) rankTier = "Interview-Ready";
  else if (overallScore >= 70) rankTier = "Competitive";
  else if (overallScore >= 55) rankTier = "Needs Polish";

  // Prioritized actionable fixes with estimated point gains
  const topFixes: HireabilityFix[] = [];

  const targetQuantified = Math.ceil(totalBullets * 0.65);
  if (totalBullets > 0 && quantifiedBullets < targetQuantified) {
    const needed = targetQuantified - quantifiedBullets;
    const gain = Math.max(4, Math.round(((100 - quantifiedImpact) * 0.3)));
    topFixes.push({
      id: "quantify-bullets",
      category: "impact",
      title: `Quantify ${needed} more experience bullet${needed === 1 ? "" : "s"}`,
      detail: `Only ${quantifiedBullets} of ${totalBullets} bullets include metrics. Aim for 65%+ with numbers, %, latency, users, or cost saved.`,
      potentialGain: gain,
    });
  }

  if (severeWeakCount > 0) {
    topFixes.push({
      id: "rewrite-weak-phrasing",
      category: "bullets",
      title: `Upgrade ${severeWeakCount} weak or tutorial-style bullet${severeWeakCount === 1 ? "" : "s"}`,
      detail: `Replace phrases like "guided project" or 1-line stubs with Action Verb + Task + Result.`,
      potentialGain: Math.min(14, severeWeakCount * 4),
    });
  }

  if (summary.length < 80 || !isBulletQuantified(summary)) {
    topFixes.push({
      id: "add-summary-metric",
      category: "summary",
      title: summary.length < 80 ? "Add a 2–3 line target summary" : "Add a headline metric to your summary",
      detail: "Recruiters scan the top third in 6–10 seconds. Anchor your summary with your strongest quantified win.",
      potentialGain: summary.length < 80 ? 8 : 5,
    });
  }

  if (recommendedPageCount === 1 && (experience.length > 5 || totalBullets + projects.length * 2 > 22)) {
    topFixes.push({
      id: "trim-to-one-page",
      category: "conciseness",
      title: "Condense to a focused 1-page resume",
      detail: `With ~${estimatedYearsExperience} yrs experience, condense older/unrelated roles so your top engineering work stays on page 1.`,
      potentialGain: 4,
    });
  }

  if (projects.length > 0 && quantifiedProjects === 0) {
    topFixes.push({
      id: "quantify-projects",
      category: "projects",
      title: "Add scope or metrics to Selected Projects",
      detail: "State user count, endpoints, latency, or business outcome for your top projects.",
      potentialGain: 3,
    });
  }

  if (hasJuniorSkillQualifier) {
    topFixes.push({
      id: "remove-skill-qualifiers",
      category: "conciseness",
      title: 'Drop qualifiers like "fundamentals" from Skills',
      detail: "List concrete tools directly (e.g., Docker, Docker Compose) rather than self-downgrading labels.",
      potentialGain: 2,
    });
  }

  topFixes.sort((a, b) => b.potentialGain - a.potentialGain);

  const isOptimal =
    overallScore >= 88 &&
    severeWeakCount === 0 &&
    quantifiedImpact >= 85 &&
    concisenessAndFocus >= 90 &&
    summaryAndStructure >= 90;

  return {
    overallScore,
    rankTier,
    isOptimal,
    estimatedYearsExperience,
    recommendedPageCount,
    quantifiedBullets,
    totalBullets,
    dimensions: {
      quantifiedImpact,
      bulletStrength,
      roleAndProjectDepth,
      concisenessAndFocus,
      summaryAndStructure,
    },
    topFixes: isOptimal ? [] : topFixes,
    weakBullets: isOptimal ? [] : weakBullets,
  };
}

/**
 * Non-destructively merges duplicate same-company entries (e.g., split Frontend/Backend
 * tracks at the same org), marks older/low-signal roles (beyond the top 4) as hidden,
 * and strips self-downgrading qualifiers ("fundamentals", "basics") from skills
 * so early-career (<5 YOE) resumes fit cleanly on 1 page.
 */
export function condenseForOnePage(parsedData: ResumeParsedData): ResumeParsedData {
  const experience = parsedData.experience ?? [];

  // 1. Merge split entries for the exact same company so 1-bullet tracks consolidate cleanly
  const mergedExperience: ExperienceItem[] = [];
  const companyIndexMap = new Map<string, number>();

  for (const exp of experience) {
    const key = exp.company.trim().toLowerCase();
    const existingIdx = companyIndexMap.get(key);
    if (existingIdx !== undefined) {
      const target = mergedExperience[existingIdx];
      const combinedBullets = [...(target.bullets ?? [])];
      for (const b of exp.bullets ?? []) {
        if (!combinedBullets.some((eb) => eb.trim() === b.trim())) {
          combinedBullets.push(b);
        }
      }
      const existingStart = parseYearMonth(target.startDate, false);
      const nextStart = parseYearMonth(exp.startDate, false);
      const earlierStart =
        existingStart !== null && nextStart !== null && nextStart < existingStart
          ? exp.startDate
          : target.startDate;

      mergedExperience[existingIdx] = {
        ...target,
        startDate: earlierStart,
        isCurrent: target.isCurrent || exp.isCurrent,
        hidden: false,
        bullets: combinedBullets,
      };
    } else {
      companyIndexMap.set(key, mergedExperience.length);
      mergedExperience.push({ ...exp });
    }
  }

  const nextExperience = mergedExperience.map((exp, idx) => {
    const isOlderStub = idx >= 4 || (idx >= 3 && (exp.bullets ?? []).length <= 1);
    return isOlderStub ? { ...exp, hidden: true } : { ...exp, hidden: false };
  });

  const nextSkills = (parsedData.skills ?? []).map((skill) =>
    skill.replace(/\s*\b(fundamentals|basics)\b/gi, "").trim()
  ).filter(Boolean);

  return {
    ...parsedData,
    skills: nextSkills,
    experience: nextExperience,
  };
}
