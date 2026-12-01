/**
 * Hunt Deck — LinkedIn Profile Readiness Scoring Engine
 * 
 * Implements PRD Module 12.4.1:
 * Computes LinkedIn Profile Readiness Score (0-100) across 6 weighted dimensions:
 *  1. Headline Optimization (25% weight)
 *  2. About Section Depth (20% weight)
 *  3. Experience Bullet Quality (20% weight)
 *  4. Skills Coverage (15% weight)
 *  5. Profile Completeness (10% weight)
 *  6. Searchability & Open-to-Work Signals (10% weight)
 */

export interface RawLinkedInProfile {
  headline?: string;
  about?: string;
  location?: string;
  industry?: string;
  customUrl?: string;
  openToWork?: boolean;
  hasFeatured?: boolean;
  skills?: Array<{ name: string; endorsementsCount?: number }>;
  experience?: Array<{
    title: string;
    company: string;
    startDate?: string;
    endDate?: string;
    bullets?: string[];
    description?: string;
  }>;
  education?: Array<{ school: string; degree?: string; fieldOfStudy?: string }>;
  certifications?: Array<{ name: string; authority?: string }>;
  projects?: Array<{ name: string; description?: string }>;
}

/** Resume Worded-style 5-section breakdown (each scored 0-10). */
export interface FiveSectionScores {
  headline: number;
  summary: number;
  experience: number;
  education: number;
  other: number;
}

export interface ModChecklistItem {
  id: string;
  category: "profile_basics" | "writing_quality" | "content_activity";
  label: string;
  passed: boolean;
  /** True when evaluated automatically from profile/PDF; false when user-attested. */
  autoDetected: boolean;
}

export interface ModChecklistReport {
  percentage: number;
  tier: "Recruiter Ready" | "In Progress" | "Needs Rework";
  passedCount: number;
  totalCount: number;
  items: ModChecklistItem[];
}

export interface CoreCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface ExperienceRoleAudit {
  index: number;
  title: string;
  company: string;
  startDate?: string;
  endDate?: string;
  bullets: string[];
  jobScore: number; // 0 - 10
  checks: CoreCheck[];
}

export interface SectionCoreChecks {
  headline: CoreCheck[];
  summary: CoreCheck[];
  experience: CoreCheck[];
  education: CoreCheck[];
  other: CoreCheck[];
}

export interface DimensionScore {
  name: string;
  score: number; // 0 - 100
  weight: number; // 0.0 - 1.0
  weightedScore: number;
  grade: "STRONG" | "FAIR" | "NEEDS_IMPROVEMENT";
  findings: string[];
  recommendations: string[];
}

export interface LinkedInReadinessAudit {
  overallScore: number; // 0 - 100
  dimensions: {
    headline: DimensionScore;
    about: DimensionScore;
    experience: DimensionScore;
    skills: DimensionScore;
    completeness: DimensionScore;
    searchability: DimensionScore;
  };
  /** First 265-character "See more" fold analysis of the About section. */
  fold: FoldAnalysis;
  /** Resume Worded-style 5-section breakdown (0-10 each). */
  sectionScores: FiveSectionScores;
  /** Granular pass/fail checks per section (Resume Worded Core Checks). */
  coreChecks: SectionCoreChecks;
  /** Per-role Experience audit (Job Score /10 + per-role checks). */
  experienceRoles: ExperienceRoleAudit[];
  /** Recruiter/Moderator tracker checklist (% + tier). */
  modChecklist: ModChecklistReport;
  /** Target keywords the audit was scored against (dynamic, not hardcoded). */
  targetKeywords: string[];
  criticalGaps: string[];
  quickWins: string[];
  summary: string;
}

/** Characters visible in a LinkedIn About section before the "…see more" fold. */
export const FOLD_CHAR_LIMIT = 265;

export interface FoldAnalysis {
  /** Character limit applied (LinkedIn desktop truncates at ~265 chars). */
  limit: number;
  /** Exactly what a recruiter sees before clicking "see more". */
  firstFoldSnippet: string;
  fullLength: number;
  isTruncated: boolean;
  /** 0–100 quality score for the visible fold. */
  foldScore: number;
  grade: "STRONG" | "FAIR" | "NEEDS_IMPROVEMENT";
  /** Target keywords that appear inside the visible fold. */
  keywordInFold: string[];
  /** Whether the fold opens with an impact hook instead of a cliché. */
  hookPresent: boolean;
  findings: string[];
  recommendations: string[];
}

const GENERIC_OPENERS = [
  "i am a passionate",
  "i am an experienced",
  "results-driven",
  "hard-working",
  "seasoned professional",
  "dynamic professional",
];

/**
 * Analyzes the first 265 characters of the About section — the only copy a
 * recruiter sees before clicking "…see more".
 */
export function analyzeFirstFold(
  about: string | undefined,
  targetKeywords: string[] = [],
  limit: number = FOLD_CHAR_LIMIT,
): FoldAnalysis {
  const findings: string[] = [];
  const recommendations: string[] = [];
  const text = (about ?? "").trim();

  if (text.length === 0) {
    return {
      limit,
      firstFoldSnippet: "",
      fullLength: 0,
      isTruncated: false,
      foldScore: 0,
      grade: "NEEDS_IMPROVEMENT",
      keywordInFold: [],
      hookPresent: false,
      findings: ["About section is empty, so there is no fold preview."],
      recommendations: [
        `Write an opening sentence under ${limit} characters that states what you build and the impact you deliver.`,
      ],
    };
  }

  const firstFoldSnippet = text.slice(0, limit).trim();
  const isTruncated = text.length > limit;
  const lowerFold = firstFoldSnippet.toLowerCase();

  const keywordInFold = targetKeywords.filter((keyword) =>
    lowerFold.includes(keyword.toLowerCase()),
  );

  const hookPresent = !GENERIC_OPENERS.some((opener) =>
    lowerFold.startsWith(opener),
  );

  let foldScore = 45;

  if (hookPresent) {
    foldScore += 15;
    findings.push("Opening line leads with impact instead of a generic cliché.");
  } else {
    recommendations.push(
      "Replace the generic opener with a specific outcome or specialization in the first sentence.",
    );
  }

  if (keywordInFold.length >= 2) {
    foldScore += 30;
    findings.push(
      `Fold surfaces ${keywordInFold.length} recruiter search keywords (${keywordInFold
        .slice(0, 3)
        .join(", ")}).`,
    );
  } else if (keywordInFold.length === 1) {
    foldScore += 18;
    recommendations.push(
      `Only one target keyword (${keywordInFold[0]}) appears before the fold. Add one or two more high-frequency terms.`,
    );
  } else {
    recommendations.push(
      `No target keywords appear in the first ${limit} characters. Front-load terms such as ${targetKeywords
        .slice(0, 2)
        .join(", ") || "your core stack"}.`,
    );
  }

  if (isTruncated) {
    const snippetEndsCleanly = /[.!?]$/.test(firstFoldSnippet);
    if (snippetEndsCleanly) {
      foldScore += 10;
      findings.push("Fold ends on a complete sentence, preserving a polished preview.");
    } else {
      recommendations.push(
        "Fold cuts off mid-sentence. Reorder the opening so the first thought completes before the truncation point.",
      );
    }
  } else {
    foldScore += 10;
    findings.push("Full About section fits before the fold — no truncation.");
  }

  const finalScore = Math.min(100, Math.max(0, foldScore));

  return {
    limit,
    firstFoldSnippet,
    fullLength: text.length,
    isTruncated,
    foldScore: finalScore,
    grade:
      finalScore >= 80
        ? "STRONG"
        : finalScore >= 60
          ? "FAIR"
          : "NEEDS_IMPROVEMENT",
    keywordInFold,
    hookPresent,
    findings,
    recommendations,
  };
}

/**
 * Derives scoring keywords from the profile itself (headline + listed skills)
 * so audits are not pinned to a hardcoded software-engineering stack.
 */
export function deriveTargetKeywords(
  profile: RawLinkedInProfile,
  fallback: string[] = [
    "TypeScript",
    "React",
    "Node.js",
    "PostgreSQL",
    "Distributed Systems",
    "AWS",
  ],
): string[] {
  const derived: string[] = [];
  const seen = new Set<string>();

  const push = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length < 2 || trimmed.length > 60) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    derived.push(trimmed);
  };

  for (const skill of profile.skills ?? []) {
    push(skill.name);
  }

  if (profile.headline) {
    for (const token of profile.headline.split(/[|·•,]/)) {
      const cleaned = token
        .replace(/\b(senior|staff|lead|principal|junior|at|open to|remote|hybrid)\b/gi, "")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (cleaned.length > 2) push(cleaned);
    }
  }

  if (derived.length === 0) {
    return [...fallback];
  }

  return derived.slice(0, 12);
}

const COMMON_METRIC_PATTERNS = [
  /\b\d+%/i,
  /\$\d+/i,
  /\b\d+[kKmMbB]\b/,
  /\b\d+\s*(users|clients|customers|engineers|teams|requests|ms|latency|reduction|increase|revenue|arr)\b/i,
];

/**
 * Demo profile used as a graceful fallback when a user has not yet imported a
 * LinkedIn PDF. Kept in the service layer so the API and UI share one source.
 */
export const SAMPLE_LINKEDIN_PROFILE: RawLinkedInProfile = {
  headline: "Software Engineer at Acme | Python & Javascript",
  about:
    "I am a passionate software engineer with 6 years of experience building web apps. Results-driven team player who enjoys coding.",
  location: "New York, NY",
  industry: "Software Development",
  openToWork: true,
  skills: [
    { name: "TypeScript", endorsementsCount: 12 },
    { name: "React", endorsementsCount: 9 },
    { name: "Node.js", endorsementsCount: 5 },
    { name: "Python", endorsementsCount: 8 },
    { name: "PostgreSQL", endorsementsCount: 4 },
  ],
  experience: [
    {
      title: "Senior Engineer",
      company: "Acme Corp",
      bullets: [
        "Responsible for writing backend APIs and maintaining databases.",
        "Built customer dashboard features with React.",
      ],
    },
    {
      title: "Software Engineer",
      company: "Startup Co",
      bullets: ["Worked on full stack features and resolved customer bugs."],
    },
  ],
  education: [{ school: "NYU", degree: "B.S. Computer Science" }],
};

/**
 * Evaluates Headline Optimization (25% weight)
 */
export function scoreHeadline(
  headline: string | undefined,
  targetKeywords: string[]
): DimensionScore {
  const findings: string[] = [];
  const recommendations: string[] = [];
  let score = 30;

  if (!headline || headline.trim() === "") {
    return {
      name: "Headline Optimization",
      score: 0,
      weight: 0.25,
      weightedScore: 0,
      grade: "NEEDS_IMPROVEMENT",
      findings: ["Headline is missing."],
      recommendations: ["Add a keyword-dense headline (80–180 characters) incorporating your target role and core stack."],
    };
  }

  const clean = headline.trim();
  const len = clean.length;

  if (len >= 60 && len <= 220) {
    score += 30;
    findings.push(`Headline length is optimal (${len} characters).`);
  } else if (len < 60) {
    score += 15;
    recommendations.push("Expand headline beyond just a job title to include core technologies and value proposition.");
  } else {
    score += 20;
    recommendations.push("Headline exceeds 220 characters; trim excess filler words.");
  }

  // Check target keyword coverage
  const lower = clean.toLowerCase();
  const matchedKeywords = targetKeywords.filter((kw) => lower.includes(kw.toLowerCase()));

  if (matchedKeywords.length >= 3) {
    score += 40;
    findings.push(`Contains ${matchedKeywords.length} key search keywords (${matchedKeywords.slice(0, 3).join(", ")}).`);
  } else if (matchedKeywords.length > 0) {
    score += matchedKeywords.length * 15;
    recommendations.push(`Add ${3 - matchedKeywords.length} more target keywords recruiters search for (e.g., ${targetKeywords.filter((k) => !matchedKeywords.includes(k)).slice(0, 2).join(", ")}).`);
  } else {
    recommendations.push(`Include high-frequency recruiter search terms: ${targetKeywords.slice(0, 3).join(", ")}.`);
  }

  // Check structure: contains separator like | or ·
  if (clean.includes("|") || clean.includes("·") || clean.includes("•")) {
    score = Math.min(100, score + 10);
  }

  const finalScore = Math.min(100, score);
  return {
    name: "Headline Optimization",
    score: finalScore,
    weight: 0.25,
    weightedScore: Math.round(finalScore * 0.25),
    grade: finalScore >= 80 ? "STRONG" : finalScore >= 60 ? "FAIR" : "NEEDS_IMPROVEMENT",
    findings,
    recommendations,
  };
}

/**
 * Evaluates About Section Depth (20% weight)
 */
export function scoreAboutSection(
  about: string | undefined,
  targetKeywords: string[]
): DimensionScore {
  const findings: string[] = [];
  const recommendations: string[] = [];
  let score = 25;

  if (!about || about.trim() === "") {
    return {
      name: "About Section Depth",
      score: 0,
      weight: 0.20,
      weightedScore: 0,
      grade: "NEEDS_IMPROVEMENT",
      findings: ["About section is empty."],
      recommendations: ["Write a 200–300 word value-first narrative covering career achievements, technical superpowers, and target role focus."],
    };
  }

  const text = about.trim();
  const words = text.split(/\s+/).filter(Boolean);

  if (words.length >= 120 && words.length <= 400) {
    score += 35;
    findings.push(`Word count is ideal (${words.length} words / ~${text.length} chars).`);
  } else if (words.length < 120) {
    score += 15;
    recommendations.push(`About section is brief (${words.length} words). Expand to at least 150 words to satisfy LinkedIn algorithm depth.`);
  } else {
    score += 25;
    recommendations.push("About section is dense. Break into concise paragraphs with clear bullet points.");
  }

  // Check for value-first opener vs bot cliché
  const lower = text.toLowerCase();
  if (lower.startsWith("i am a passionate") || lower.startsWith("i am an experienced") || lower.startsWith("results-driven")) {
    score -= 15;
    recommendations.push("Replace generic opening ('I am a passionate...') with an impact-driven executive summary of what you build.");
  } else {
    score += 15;
    findings.push("Strong narrative opening free of hollow cliché phrasing.");
  }

  // Check target keyword density
  const matched = targetKeywords.filter((kw) => lower.includes(kw.toLowerCase()));
  if (matched.length >= 4) {
    score += 25;
    findings.push(`Contains rich recruiter search keywords (${matched.slice(0, 4).join(", ")}).`);
  } else {
    recommendations.push(`Weave in essential competencies: ${targetKeywords.slice(0, 3).join(", ")}.`);
  }

  const finalScore = Math.min(100, Math.max(0, score));
  return {
    name: "About Section Depth",
    score: finalScore,
    weight: 0.20,
    weightedScore: Math.round(finalScore * 0.20),
    grade: finalScore >= 80 ? "STRONG" : finalScore >= 60 ? "FAIR" : "NEEDS_IMPROVEMENT",
    findings,
    recommendations,
  };
}

/**
 * Evaluates Experience Bullet Quality (20% weight)
 */
export function scoreExperienceQuality(
  experience: RawLinkedInProfile["experience"]
): DimensionScore {
  const findings: string[] = [];
  const recommendations: string[] = [];

  if (!experience || experience.length === 0) {
    return {
      name: "Experience Bullet Quality",
      score: 0,
      weight: 0.20,
      weightedScore: 0,
      grade: "NEEDS_IMPROVEMENT",
      findings: ["No experience history recorded."],
      recommendations: ["Add past roles with achievement-oriented bullet points."],
    };
  }

  const allBullets: string[] = [];
  for (const exp of experience) {
    if (exp.bullets && exp.bullets.length > 0) {
      allBullets.push(...exp.bullets);
    } else if (exp.description) {
      const split = exp.description.split("\n").filter((l) => l.trim().length > 10);
      allBullets.push(...split);
    }
  }

  if (allBullets.length === 0) {
    return {
      name: "Experience Bullet Quality",
      score: 25,
      weight: 0.20,
      weightedScore: 5,
      grade: "NEEDS_IMPROVEMENT",
      findings: ["Experience entries lack granular achievement bullets."],
      recommendations: ["Add 3–5 bullet points per position detailing specific accomplishments."],
    };
  }

  // Count quantified bullets
  let quantifiedCount = 0;
  for (const bullet of allBullets) {
    if (COMMON_METRIC_PATTERNS.some((pattern) => pattern.test(bullet))) {
      quantifiedCount++;
    }
  }

  const metricRatio = quantifiedCount / allBullets.length;
  const score = Math.round(metricRatio * 70) + 30;

  if (metricRatio >= 0.5) {
    findings.push(`${Math.round(metricRatio * 100)}% of bullets include measurable metrics (%, $, scale).`);
  } else {
    recommendations.push(`Only ${Math.round(metricRatio * 100)}% of bullets are quantified. Convert task descriptions into Google XYZ metrics.`);
  }

  const finalScore = Math.min(100, Math.max(30, score));
  return {
    name: "Experience Bullet Quality",
    score: finalScore,
    weight: 0.20,
    weightedScore: Math.round(finalScore * 0.20),
    grade: finalScore >= 80 ? "STRONG" : finalScore >= 60 ? "FAIR" : "NEEDS_IMPROVEMENT",
    findings,
    recommendations,
  };
}

/**
 * Evaluates Skills Coverage (15% weight)
 */
export function scoreSkillsCoverage(
  skills: RawLinkedInProfile["skills"],
  targetKeywords: string[]
): DimensionScore {
  const findings: string[] = [];
  const recommendations: string[] = [];

  const userSkillNames = (skills || []).map((s) => s.name.trim().toLowerCase());
  const skillCount = userSkillNames.length;

  if (skillCount === 0) {
    return {
      name: "Skills Coverage",
      score: 0,
      weight: 0.15,
      weightedScore: 0,
      grade: "NEEDS_IMPROVEMENT",
      findings: ["No skills added to profile."],
      recommendations: ["Add at least 15 verified skills to maximize recruiter search matches."],
    };
  }

  let score = 0;

  // Quantity check
  if (skillCount >= 15) {
    score += 40;
    findings.push(`Profile has healthy skill volume (${skillCount} skills listed).`);
  } else {
    score += Math.round((skillCount / 15) * 35);
    recommendations.push(`You have ${skillCount} skills. Add up to 20 relevant technologies to increase discoverability.`);
  }

  // Keyword overlap check
  const matched = targetKeywords.filter((kw) => userSkillNames.includes(kw.toLowerCase()));
  const matchRatio = targetKeywords.length > 0 ? matched.length / targetKeywords.length : 0.8;

  score += Math.round(matchRatio * 60);

  if (matched.length >= 4) {
    findings.push(`Matches high-frequency target skills: ${matched.slice(0, 4).join(", ")}.`);
  } else {
    const missing = targetKeywords.filter((kw) => !userSkillNames.includes(kw.toLowerCase()));
    recommendations.push(`Add essential missing skills: ${missing.slice(0, 3).join(", ")}.`);
  }

  const finalScore = Math.min(100, Math.max(20, score));
  return {
    name: "Skills Coverage",
    score: finalScore,
    weight: 0.15,
    weightedScore: Math.round(finalScore * 0.15),
    grade: finalScore >= 80 ? "STRONG" : finalScore >= 60 ? "FAIR" : "NEEDS_IMPROVEMENT",
    findings,
    recommendations,
  };
}

/**
 * Evaluates Profile Completeness (10% weight)
 */
export function scoreProfileCompleteness(profile: RawLinkedInProfile): DimensionScore {
  const findings: string[] = [];
  const recommendations: string[] = [];
  let score = 0;

  if (profile.headline && profile.headline.trim()) {
    score += 20;
  } else {
    recommendations.push("Missing professional headline.");
  }

  if (profile.about && profile.about.trim().length > 50) {
    score += 20;
  } else {
    recommendations.push("Missing About narrative.");
  }

  if (profile.experience && profile.experience.length >= 2) {
    score += 25;
    findings.push("Contains multi-role career history.");
  } else if (profile.experience && profile.experience.length > 0) {
    score += 15;
  } else {
    recommendations.push("Add current and prior experience.");
  }

  if (profile.education && profile.education.length > 0) {
    score += 15;
    findings.push("Education credentials listed.");
  } else {
    recommendations.push("Add education history or self-directed credentials.");
  }

  if (profile.skills && profile.skills.length >= 5) {
    score += 20;
  } else {
    recommendations.push("List at least 5 core skills.");
  }

  const finalScore = Math.min(100, score);
  return {
    name: "Profile Completeness",
    score: finalScore,
    weight: 0.10,
    weightedScore: Math.round(finalScore * 0.10),
    grade: finalScore >= 80 ? "STRONG" : finalScore >= 60 ? "FAIR" : "NEEDS_IMPROVEMENT",
    findings,
    recommendations,
  };
}

/**
 * Evaluates Searchability & Open-to-Work Signals (10% weight)
 */
export function scoreSearchability(profile: RawLinkedInProfile): DimensionScore {
  const findings: string[] = [];
  const recommendations: string[] = [];
  let score = 40;

  if (profile.location && profile.location.trim()) {
    score += 30;
    findings.push(`Location specified (${profile.location}) for geo-targeted recruiter filtering.`);
  } else {
    recommendations.push("Specify your location/city to appear in regional candidate searches.");
  }

  if (profile.openToWork) {
    score += 30;
    findings.push("Open to Work signal enabled for recruiters.");
  } else {
    recommendations.push("Enable 'Open to Work' (Recruiters Only) in LinkedIn privacy settings.");
  }

  const finalScore = Math.min(100, score);
  return {
    name: "Searchability",
    score: finalScore,
    weight: 0.10,
    weightedScore: Math.round(finalScore * 0.10),
    grade: finalScore >= 80 ? "STRONG" : finalScore >= 60 ? "FAIR" : "NEEDS_IMPROVEMENT",
    findings,
    recommendations,
  };
}

export function isCleanCustomUrl(url?: string): boolean {
  if (!url || !url.trim()) return false;
  const match = url.match(/linkedin\.com\/in\/([a-zA-Z0-9_-]+)/i);
  if (!match?.[1]) return false;
  const slug = match[1];
  // Default LinkedIn handles end with a random hex/numeric ID suffix like -4a8b1234 or -12345678
  return !/-[0-9a-f]{6,}$/i.test(slug) && !/-\d{5,}$/.test(slug);
}

function hasScannableFormatting(about?: string): boolean {
  if (!about || !about.trim()) return false;
  const hasParagraphBreaks = about.includes("\n\n") || about.split("\n").length >= 3;
  const hasBullets = /(^|\n)\s*[•\-*–]\s+/.test(about);
  return hasParagraphBreaks || hasBullets;
}

function hasClearCta(about?: string): boolean {
  if (!about || !about.trim()) return false;
  return /\b(connect|reach out|message|dm|email|open to|exploring|chat|conversation|contact)\b/i.test(
    about,
  );
}

function computeFiveSectionScores(
  profile: RawLinkedInProfile,
  headlineDim: DimensionScore,
  aboutDim: DimensionScore,
  experienceDim: DimensionScore,
): FiveSectionScores {
  const toTen = (n: number) => Math.max(0, Math.min(10, Math.round(n / 10)));

  // Education /10
  let educationScore = 0;
  if (profile.education && profile.education.length > 0) {
    const first = profile.education[0];
    educationScore = 5;
    if (first.degree) educationScore += 3;
    if (first.fieldOfStudy || profile.education.length > 1) educationScore += 2;
  }

  // Other /10 (custom URL, certifications, projects, featured, location, openToWork)
  let otherScore = 0;
  if (isCleanCustomUrl(profile.customUrl)) otherScore += 2;
  if (profile.certifications && profile.certifications.length > 0) otherScore += 2;
  if (profile.projects && profile.projects.length > 0) otherScore += 2;
  if (profile.hasFeatured) otherScore += 2;
  if (profile.location?.trim()) otherScore += 1;
  if (profile.openToWork) otherScore += 1;

  return {
    headline: toTen(headlineDim.score),
    summary: toTen(aboutDim.score),
    experience: toTen(experienceDim.score),
    education: Math.min(10, educationScore),
    other: Math.min(10, otherScore),
  };
}

function computeModChecklist(
  profile: RawLinkedInProfile,
  fold: FoldAnalysis,
): ModChecklistReport {
  const skillsCount = profile.skills?.length ?? 0;
  const hasEndorsements = Boolean(
    profile.skills?.some((s) => (s.endorsementsCount ?? 0) > 0),
  );

  const items: ModChecklistItem[] = [
    {
      id: "custom_url",
      category: "profile_basics",
      label: "Custom LinkedIn URL (no random trailing digits)",
      passed: isCleanCustomUrl(profile.customUrl),
      autoDetected: true,
    },
    {
      id: "featured_section",
      category: "profile_basics",
      label: "Featured section populated (pin posts, portfolio, or resume)",
      passed: Boolean(profile.hasFeatured),
      autoDetected: false,
    },
    {
      id: "projects_section",
      category: "profile_basics",
      label: "Projects section populated with measurable outcomes",
      passed: Boolean(profile.projects && profile.projects.length > 0),
      autoDetected: true,
    },
    {
      id: "skills_10_plus",
      category: "profile_basics",
      label: "10+ relevant skills listed (Top 3 pinned)",
      passed: skillsCount >= 10,
      autoDetected: true,
    },
    {
      id: "certifications",
      category: "profile_basics",
      label: "Licenses & certifications added",
      passed: Boolean(profile.certifications && profile.certifications.length > 0),
      autoDetected: true,
    },
    {
      id: "endorsements",
      category: "profile_basics",
      label: "Peer skill endorsements received",
      passed: hasEndorsements,
      autoDetected: false,
    },
    {
      id: "strong_hook",
      category: "writing_quality",
      label: "Strong first-265-char About hook (no cliché opener)",
      passed: fold.hookPresent,
      autoDetected: true,
    },
    {
      id: "scannable_formatting",
      category: "writing_quality",
      label: "Scannable About formatting (short paragraphs or bullets)",
      passed: hasScannableFormatting(profile.about),
      autoDetected: true,
    },
    {
      id: "clear_cta",
      category: "writing_quality",
      label: "Clear call-to-action at the end of About",
      passed: hasClearCta(profile.about),
      autoDetected: true,
    },
    {
      id: "content_journey",
      category: "content_activity",
      label: "Published post sharing your career journey",
      passed: false,
      autoDetected: false,
    },
    {
      id: "content_skill_tool",
      category: "content_activity",
      label: "Published post teaching a skill, tool, or project",
      passed: false,
      autoDetected: false,
    },
    {
      id: "content_lesson_news",
      category: "content_activity",
      label: "Published post on a lesson learned or industry news",
      passed: false,
      autoDetected: false,
    },
    {
      id: "content_carousel",
      category: "content_activity",
      label: "Published at least one carousel / document post",
      passed: false,
      autoDetected: false,
    },
    {
      id: "activity_comments_5",
      category: "content_activity",
      label: "Commented thoughtfully on 5+ industry posts",
      passed: false,
      autoDetected: false,
    },
    {
      id: "activity_streak_2w",
      category: "content_activity",
      label: "Maintained a 2-week posting/engagement streak",
      passed: false,
      autoDetected: false,
    },
    {
      id: "activity_photo_post",
      category: "content_activity",
      label: "Included a face or real photo in at least one post",
      passed: false,
      autoDetected: false,
    },
  ];

  const passedCount = items.filter((item) => item.passed).length;
  const percentage = Math.round((passedCount / items.length) * 100);
  const tier: ModChecklistReport["tier"] =
    percentage >= 80
      ? "Recruiter Ready"
      : percentage >= 50
        ? "In Progress"
        : "Needs Rework";

  return {
    percentage,
    tier,
    passedCount,
    totalCount: items.length,
    items,
  };
}

const PASSIVE_DUTY_PATTERN =
  /^(responsible for|worked on|helped with|assisted with|duties included|tasked with)\b/i;

const BUZZWORD_PATTERN =
  /\b(passionate|guru|ninja|rockstar|wizard|results-driven|team player|hardworking|detail-oriented|self-starter)\b/i;

function buildCoreChecksAndRoles(
  profile: RawLinkedInProfile,
  resolvedKeywords: string[],
  fold: FoldAnalysis,
): { coreChecks: SectionCoreChecks; experienceRoles: ExperienceRoleAudit[] } {
  // 1. Headline checks
  const hl = (profile.headline ?? "").trim();
  const hlWords = hl ? hl.split(/\s+/).filter(Boolean).length : 0;
  const hlLower = hl.toLowerCase();
  const hlMatched = resolvedKeywords.filter((k) => hlLower.includes(k.toLowerCase()));
  const headlineChecks: CoreCheck[] = [
    {
      id: "hl_length",
      label: "Headline length",
      passed: hl.length >= 60 && hl.length <= 220,
      detail: hl
        ? `${hlWords} words and ${hl.length}/220 characters (aim for 60–220 chars).`
        : "Headline is empty.",
    },
    {
      id: "hl_skills",
      label: "Good use of hard skills",
      passed: hlMatched.length >= 2,
      detail:
        hlMatched.length >= 2
          ? `Includes ${hlMatched.slice(0, 4).join(", ")}.`
          : `Only ${hlMatched.length} target keywords detected; include 2–4 core skills.`,
    },
    {
      id: "hl_structure",
      label: "Scannable separators (| or ·)",
      passed: hl.includes("|") || hl.includes("·") || hl.includes("•"),
      detail:
        hl.includes("|") || hl.includes("·") || hl.includes("•")
          ? "Uses clear visual dividers for recruiter scanning."
          : "Separate role, stack, and value proposition with | or ·.",
    },
    {
      id: "hl_no_buzzwords",
      label: "No buzzwords or clichés",
      passed: hl.length > 0 && !BUZZWORD_PATTERN.test(hl),
      detail: !BUZZWORD_PATTERN.test(hl)
        ? "Free of hollow adjectives like 'passionate' or 'guru'."
        : "Remove generic buzzwords and replace with concrete skills or outcomes.",
    },
  ];

  // 2. Summary / About checks
  const about = (profile.about ?? "").trim();
  const aboutWords = about ? about.split(/\s+/).filter(Boolean).length : 0;
  const aboutLower = about.toLowerCase();
  const aboutMatched = resolvedKeywords.filter((k) => aboutLower.includes(k.toLowerCase()));
  const aboutHasMetrics = COMMON_METRIC_PATTERNS.some((p) => p.test(about));
  const summaryChecks: CoreCheck[] = [
    {
      id: "sum_length",
      label: "Summary length",
      passed: aboutWords >= 120 && aboutWords <= 400,
      detail: about
        ? `${aboutWords} words (aim for 120–300 words).`
        : "No About/Summary section found.",
    },
    {
      id: "sum_fold",
      label: "265-char 'See more' fold hook",
      passed: fold.hookPresent,
      detail: fold.hookPresent
        ? "Opening lines avoid generic clichés and lead with value."
        : "Front-load an outcome or specialty in the first 265 characters.",
    },
    {
      id: "sum_skills",
      label: "Target keyword coverage",
      passed: aboutMatched.length >= 3,
      detail:
        aboutMatched.length >= 3
          ? `Contains ${aboutMatched.slice(0, 4).join(", ")}.`
          : `Include more target keywords (${resolvedKeywords.slice(0, 3).join(", ")}).`,
    },
    {
      id: "sum_metrics",
      label: "Use of quantified metrics",
      passed: aboutHasMetrics,
      detail: aboutHasMetrics
        ? "Includes measurable numbers, %, or scale."
        : "Add at least 1–2 concrete metrics (%, $, latency, users).",
    },
    {
      id: "sum_scannable",
      label: "Scannable formatting & CTA",
      passed: hasScannableFormatting(about) && hasClearCta(about),
      detail:
        hasScannableFormatting(about) && hasClearCta(about)
          ? "Uses clean paragraph breaks/bullets and ends with a clear CTA."
          : "Break text into short paragraphs/bullets and end with a clear call to action.",
    },
  ];

  // 3. Per-Role Experience audits
  const experienceRoles: ExperienceRoleAudit[] = (profile.experience ?? []).map(
    (exp, index) => {
      const bullets =
        exp.bullets && exp.bullets.length > 0
          ? exp.bullets
          : exp.description
            ? exp.description
                .split("\n")
                .map((l) => l.trim())
                .filter((l) => l.length > 10)
            : [];

      const roleText = `${exp.title} ${bullets.join(" ")}`.toLowerCase();
      const matchedInRole = resolvedKeywords.filter((k) =>
        roleText.includes(k.toLowerCase()),
      );
      const quantified = bullets.filter((b) =>
        COMMON_METRIC_PATTERNS.some((p) => p.test(b)),
      ).length;
      const passiveCount = bullets.filter((b) => PASSIVE_DUTY_PATTERN.test(b)).length;
      const specificTitle =
        exp.title.trim().split(/\s+/).length >= 2 &&
        !/^(intern|developer|engineer|consultant)$/i.test(exp.title.trim());

      const checks: CoreCheck[] = [
        {
          id: `exp_${index}_details`,
          label: "Work description details",
          passed: bullets.length >= 2,
          detail:
            bullets.length >= 2
              ? `${bullets.length} achievement lines recorded.`
              : bullets.length === 1
                ? "Only 1 line found — add 2–4 impact bullets."
                : "No bullet points or description found for this role.",
        },
        {
          id: `exp_${index}_metrics`,
          label: "Quantified impact",
          passed: quantified >= 1,
          detail:
            quantified >= 1
              ? `${quantified} of ${bullets.length} lines include measurable metrics.`
              : "Add numbers, %, $, or user scale to prove impact.",
        },
        {
          id: `exp_${index}_active`,
          label: "Active voice (no passive duty openers)",
          passed: bullets.length > 0 && passiveCount === 0,
          detail:
            bullets.length === 0
              ? "Add bullets starting with strong action verbs (Built, Scaled, Reduced)."
              : passiveCount === 0
                ? "No passive 'Responsible for / Worked on' openers detected."
                : `${passiveCount} bullet(s) start with passive phrasing ('Responsible for...').`,
        },
        {
          id: `exp_${index}_skills`,
          label: "Hard skills in role",
          passed: matchedInRole.length >= 1,
          detail:
            matchedInRole.length >= 1
              ? `References ${matchedInRole.slice(0, 3).join(", ")}.`
              : "Weave target technical/domain keywords into this role.",
        },
        {
          id: `exp_${index}_title`,
          label: "Specific job title",
          passed: specificTitle,
          detail: specificTitle
            ? `'${exp.title}' clearly communicates role scope.`
            : `'${exp.title}' is generic — clarify specialization if accurate.`,
        },
      ];

      const passedRoleChecks = checks.filter((c) => c.passed).length;
      const jobScore = Math.round((passedRoleChecks / checks.length) * 10);

      return {
        index,
        title: exp.title,
        company: exp.company,
        startDate: exp.startDate,
        endDate: exp.endDate,
        bullets,
        jobScore,
        checks,
      };
    },
  );

  const experienceChecks: CoreCheck[] = [
    {
      id: "exp_count",
      label: "Experience history present",
      passed: experienceRoles.length > 0,
      detail:
        experienceRoles.length > 0
          ? `${experienceRoles.length} role(s) parsed.`
          : "No experience entries detected.",
    },
    {
      id: "exp_bullets_avg",
      label: "Average role quality",
      passed:
        experienceRoles.length > 0 &&
        experienceRoles.reduce((acc, r) => acc + r.jobScore, 0) /
          experienceRoles.length >=
          7,
      detail:
        experienceRoles.length > 0
          ? `Average Job Score: ${Math.round(
              experienceRoles.reduce((acc, r) => acc + r.jobScore, 0) /
                experienceRoles.length,
            )}/10 across ${experienceRoles.length} role(s).`
          : "Add roles with quantified bullets.",
    },
  ];

  // 4. Education checks
  const edu = profile.education ?? [];
  const educationChecks: CoreCheck[] = [
    {
      id: "edu_present",
      label: "Education listed",
      passed: edu.length > 0,
      detail:
        edu.length > 0
          ? `${edu.length} education entry/entries found.`
          : "Add your degree, bootcamp, or self-directed credentials.",
    },
    {
      id: "edu_degree",
      label: "Degree / field of study specified",
      passed: Boolean(edu[0]?.degree || edu[0]?.fieldOfStudy),
      detail:
        edu[0]?.degree || edu[0]?.fieldOfStudy
          ? `${edu[0]?.degree ?? ""} ${edu[0]?.fieldOfStudy ?? ""}`.trim()
          : "Include degree or specialization for recruiter keyword filters.",
    },
  ];

  // 5. Other checks (Custom URL, Certifications, Projects, Location, Photo note)
  const otherChecks: CoreCheck[] = [
    {
      id: "other_url",
      label: "Custom LinkedIn profile URL",
      passed: isCleanCustomUrl(profile.customUrl),
      detail: profile.customUrl
        ? isCleanCustomUrl(profile.customUrl)
          ? `Clean handle detected (${profile.customUrl}).`
          : `URL has trailing numbers (${profile.customUrl}) — customize it on LinkedIn.`
        : "Add or import your custom linkedin.com/in/your-name URL.",
    },
    {
      id: "other_certs",
      label: "Certifications section",
      passed: Boolean(profile.certifications && profile.certifications.length > 0),
      detail:
        profile.certifications && profile.certifications.length > 0
          ? `${profile.certifications.length} certification(s) detected.`
          : "No certifications found — add relevant credentials if applicable.",
    },
    {
      id: "other_projects",
      label: "Projects section",
      passed: Boolean(profile.projects && profile.projects.length > 0),
      detail:
        profile.projects && profile.projects.length > 0
          ? `${profile.projects.length} project(s) detected.`
          : "Add 2–3 featured projects with links and metrics.",
    },
    {
      id: "other_location",
      label: "Location specified",
      passed: Boolean(profile.location?.trim()),
      detail: profile.location?.trim()
        ? `Location set to ${profile.location}.`
        : "Set your city/region for geo-targeted recruiter searches.",
    },
  ];

  return {
    coreChecks: {
      headline: headlineChecks,
      summary: summaryChecks,
      experience: experienceChecks,
      education: educationChecks,
      other: otherChecks,
    },
    experienceRoles,
  };
}

/**
 * Orchestrates complete LinkedIn profile audit.
 *
 * When `targetKeywords` is omitted the list is derived from the profile's own
 * skills and headline (falling back to a sane default stack), so the audit is
 * never pinned to a hardcoded software-engineering keyword list.
 */
export function auditLinkedInProfile(
  profile: RawLinkedInProfile,
  targetKeywords?: string[],
): LinkedInReadinessAudit {
  const resolvedKeywords =
    targetKeywords && targetKeywords.length > 0
      ? targetKeywords
      : deriveTargetKeywords(profile);

  const headline = scoreHeadline(profile.headline, resolvedKeywords);
  const about = scoreAboutSection(profile.about, resolvedKeywords);
  const experience = scoreExperienceQuality(profile.experience);
  const skills = scoreSkillsCoverage(profile.skills, resolvedKeywords);
  const completeness = scoreProfileCompleteness(profile);
  const searchability = scoreSearchability(profile);
  const fold = analyzeFirstFold(profile.about, resolvedKeywords);
  const { coreChecks, experienceRoles } = buildCoreChecksAndRoles(
    profile,
    resolvedKeywords,
    fold,
  );
  const rawSectionScores = computeFiveSectionScores(profile, headline, about, experience);
  const avgExpTen =
    experienceRoles.length > 0
      ? Math.round(
          experienceRoles.reduce((sum, r) => sum + r.jobScore, 0) /
            experienceRoles.length,
        )
      : 0;
  const sectionScores: FiveSectionScores = {
    ...rawSectionScores,
    // Match Resume Worded: Experience /10 is the average of individual role Job Scores
    experience: experienceRoles.length > 0 ? avgExpTen : rawSectionScores.experience,
  };
  const modChecklist = computeModChecklist(profile, fold);

  const overallScore =
    headline.weightedScore +
    about.weightedScore +
    experience.weightedScore +
    skills.weightedScore +
    completeness.weightedScore +
    searchability.weightedScore;

  const criticalGaps: string[] = [];
  const quickWins: string[] = [];

  const allDims = [headline, about, experience, skills, completeness, searchability];
  for (const dim of allDims) {
    if (dim.grade === "NEEDS_IMPROVEMENT" && dim.recommendations.length > 0) {
      criticalGaps.push(`${dim.name}: ${dim.recommendations[0]}`);
    } else if (dim.recommendations.length > 0) {
      quickWins.push(`${dim.name}: ${dim.recommendations[0]}`);
    }
  }

  if (fold.grade === "NEEDS_IMPROVEMENT" && fold.recommendations.length > 0) {
    criticalGaps.push(`See More Fold: ${fold.recommendations[0]}`);
  } else if (fold.recommendations.length > 0) {
    quickWins.push(`See More Fold: ${fold.recommendations[0]}`);
  }

  let summary = `Your LinkedIn Readiness Score is ${overallScore}/100. `;
  if (overallScore >= 85) {
    summary += "Your profile is primed for recruiter algorithmic search and high-intent inbound inquiries.";
  } else if (overallScore >= 70) {
    summary += "Good foundation. Optimizing your headline keywords and quantifying experience bullets will significantly boost inbound recruiter impressions.";
  } else {
    summary += "Recruiter search visibility is currently restricted. Implementing the recommended headline structure and About narrative will unlock 3–5x more search appearances.";
  }

  if (fold.isTruncated && fold.grade !== "STRONG") {
    summary += ` Your About section is truncated at the ${FOLD_CHAR_LIMIT}-character fold; front-load the strongest outcome and keywords.`;
  }

  return {
    overallScore,
    dimensions: {
      headline,
      about,
      experience,
      skills,
      completeness,
      searchability,
    },
    fold,
    sectionScores,
    coreChecks,
    experienceRoles,
    modChecklist,
    targetKeywords: resolvedKeywords,
    criticalGaps,
    quickWins,
    summary,
  };
}
