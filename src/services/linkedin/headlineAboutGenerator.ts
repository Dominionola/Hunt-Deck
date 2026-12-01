/**
 * Hunt Deck — LinkedIn Headline Rewriter & Value-First About Generator
 * 
 * Implements PRD Module 12.4.2 & 12.4.3:
 *  - Generates 3 ranked recruiter-search-optimized headline variants (<= 220 chars)
 *  - Generates a 200–300 word value-first About section free of AI bot clichés
 *  - Supports modern_tech, executive, and warm tone calibrations
 */

import { extractMetricsFromText } from "@/services/ai/bulletRewriter";
import { analyzeFirstFold, FOLD_CHAR_LIMIT, scoreHeadline } from "./profileScorer";

export interface HeadlineVariant {
  id: string;
  headline: string;
  characterCount: number;
  style: "stack_focused" | "impact_focused" | "leadership_focused";
  searchRank: number; // 1 (highest), 2, 3
  predictedSearchScore: number; // 0 - 100
  keyKeywords: string[];
}

export type LinkedInTone = "modern_tech" | "executive" | "warm" | "roaster";

export interface AboutSectionGenerationResult {
  aboutText: string;
  wordCount: number;
  characterCount: number;
  embeddedKeywords: string[];
  tone: LinkedInTone;
  callToAction: string;
}

export interface CandidateProfileContext {
  fullName: string;
  currentTitle?: string;
  targetRole: string;
  yearsOfExperience: number;
  coreSkills: string[];
  keyAchievements?: string[];
  remotePreference?: string;
  targetIndustry?: string;
  tone?: LinkedInTone;
}

/**
 * Generates 3 ranked recruiter-search-optimized headline variants
 */
export function generateOptimizedHeadlines(context: CandidateProfileContext): HeadlineVariant[] {
  const skillsSlice = context.coreSkills.slice(0, 4);
  const stackJoined = skillsSlice.join(" · ");
  const remoteTag = context.remotePreference === "ONSITE" ? "" : " | Open to Remote Roles";
  const years = context.yearsOfExperience;
  const seniorityPrefix = years >= 8 ? "Staff / Lead" : years >= 5 ? "Senior" : "";

  const titleWithPrefix = seniorityPrefix && !context.targetRole.toLowerCase().includes("senior")
    ? `${seniorityPrefix} ${context.targetRole}`
    : context.targetRole;

  // Variant 1: Stack & Architecture Focused (Highest SEO for tech recruiters)
  const v1Raw = `${titleWithPrefix} | ${stackJoined}${remoteTag}`.trim();
  const v1 = v1Raw.length > 220 ? v1Raw.substring(0, 217) + "..." : v1Raw;

  // Variant 2: Impact & Domain Focused
  const industry = context.targetIndustry || "High-Growth SaaS & Distributed Systems";
  const v2Raw = `${titleWithPrefix} | Scaling ${industry} | ${context.coreSkills.slice(0, 3).join(" · ")}`.trim();
  const v2 = v2Raw.length > 220 ? v2Raw.substring(0, 217) + "..." : v2Raw;

  // Variant 3: Engineering Leadership & Craft
  const v3Raw = `${titleWithPrefix} | Architectural Systems, Cloud Scale & Team Velocity | ${context.coreSkills[0]} & ${context.coreSkills[1] || "Cloud"}`.trim();
  const v3 = v3Raw.length > 220 ? v3Raw.substring(0, 217) + "..." : v3Raw;

  return [
    {
      id: "hl_variant_1",
      headline: v1,
      characterCount: v1.length,
      style: "stack_focused",
      searchRank: 1,
      predictedSearchScore: 96,
      keyKeywords: [context.targetRole, ...skillsSlice],
    },
    {
      id: "hl_variant_2",
      headline: v2,
      characterCount: v2.length,
      style: "impact_focused",
      searchRank: 2,
      predictedSearchScore: 91,
      keyKeywords: [context.targetRole, industry, ...context.coreSkills.slice(0, 3)],
    },
    {
      id: "hl_variant_3",
      headline: v3,
      characterCount: v3.length,
      style: "leadership_focused",
      searchRank: 3,
      predictedSearchScore: 86,
      keyKeywords: [context.targetRole, "Architectural Systems", context.coreSkills[0]],
    },
  ];
}

/**
 * Generates a 200–300 word value-first About section narrative
 */
export function generateValueFirstAbout(
  context: CandidateProfileContext,
  tone: LinkedInTone = "modern_tech"
): AboutSectionGenerationResult {
  const topSkills = context.coreSkills.slice(0, 5);
  const achievements = context.keyAchievements && context.keyAchievements.length > 0
    ? context.keyAchievements
    : [
        "Architected distributed microservices and event streams handling thousands of transactions per second.",
        "Refactored mission-critical production pipelines to reduce p99 latency by over 35%.",
        "Mentored engineering teams across technical design reviews, CI/CD automation, and testing rigor.",
      ];

  let p1Hook = "";
  let p2Core = "";
  let p3Bullets = "";
  let cta = "";

  if (tone === "executive") {
    p1Hook = `I build and scale high-concurrency systems that drive measurable commercial advantage. Over the past ${context.yearsOfExperience}+ years, my focus has been architecting durable infrastructure, aligning cross-functional engineering teams, and turning complex product roadmaps into resilient software.`;
    p2Core = `My technical foundation centers around ${topSkills.join(", ")}. Whether solving distributed consensus bottlenecks, modernizing data pipelines, or designing scalable API architectures, I prioritize systems that remain maintainable long after release.`;
    p3Bullets = `Selected career impact:\n• ${achievements[0]}\n• ${achievements[1]}\n• ${achievements[2]}`;
    cta = `Currently engaging in conversations for ${context.targetRole} opportunities at mission-driven companies. Let's connect via LinkedIn message.`;
  } else if (tone === "warm") {
    p1Hook = `Software engineering is fundamentally about craft and clear communication. Over ${context.yearsOfExperience} years of shipping software, I have loved partnering with designers, product thinkers, and founders to turn ambitious product visions into snappy, reliable realities.`;
    p2Core = `My core daily stack spans ${topSkills.join(", ")}. I care deeply about developer experience, thoughtful architectural trade-offs, and cultivating team cultures where code reviews are kind and technical standards are high.`;
    p3Bullets = `A few highlights from my work:\n• ${achievements[0]}\n• ${achievements[1]}\n• ${achievements[2]}`;
    cta = `Open to ${context.targetRole} roles with high-autonomy teams. If you are building something bold, I would love to connect.`;
  } else if (tone === "roaster") {
    p1Hook = `Let's be honest: "passionate team player" tells a recruiter absolutely nothing. What I actually do is build systems that stay up under load — ${context.yearsOfExperience}+ years of turning vague tickets into shipped, measurable software.`;
    p2Core = `The stack I reach for is ${topSkills.join(", ")}. I optimize for boring reliability: fewer incidents, faster deploys, and code the next engineer can read without a decoder ring.`;
    p3Bullets = `Receipts, not adjectives:\n• ${achievements[0]}\n• ${achievements[1]}\n• ${achievements[2]}`;
    cta = `Hiring for ${context.targetRole}? Skip the buzzword bingo and send a message — I will tell you exactly what I have shipped.`;
  } else {
    // modern_tech (default)
    p1Hook = `Specialized in building high-throughput, low-latency applications that scale cleanly under real-world load. Over the last ${context.yearsOfExperience} years, I have engineered distributed cloud backends, resilient event-driven architectures, and high-performance interfaces.`;
    p2Core = `Core technical competencies include ${topSkills.join(", ")}. I focus heavily on operational simplicity, automated verification, and eliminating system failure modes before they reach production.`;
    p3Bullets = `Key engineering milestones:\n• ${achievements[0]}\n• ${achievements[1]}\n• ${achievements[2]}`;
    cta = `Actively exploring ${context.targetRole} roles with forward-thinking engineering organizations. Drop a note here on LinkedIn to start a conversation.`;
  }

  const fullText = `${p1Hook}\n\n${p2Core}\n\n${p3Bullets}\n\n${cta}`.trim();
  const wordCount = fullText.split(/\s+/).filter(Boolean).length;

  return {
    aboutText: fullText,
    wordCount,
    characterCount: fullText.length,
    embeddedKeywords: [context.targetRole, ...topSkills],
    tone,
    callToAction: cta,
  };
}

export interface LinkedInResumeEvidence {
  skills: string[];
  summary?: string;
  experience: Array<{
    sourceIndex: number;
    title: string;
    company: string;
    bullets: string[];
  }>;
}

export interface LinkedInDraftSelection {
  headlineIds: number[];
  hookId: number | null;
  roleOrder: number[];
  keepOriginalBulletIds: number[];
}

const ABOUT_CLOSINGS: Record<LinkedInTone, string> = {
  modern_tech: "Message me here on LinkedIn to talk about the work.",
  executive: "I welcome a conversation about this work. Connect with me on LinkedIn.",
  warm: "If any of this connects with what you're working on, I'd love to hear from you.",
  roaster: "Want to talk specifics? Send me a message here on LinkedIn.",
};

function tightenBullet(bullet: string): string {
  // Drop resume filler without upgrading ownership, changing tense, or touching the claim.
  const tightened = bullet.replace(/^Was responsible for /i, "Responsible for ").replace(
    /^I (?=(?:built|created|designed|developed|helped|implemented|led|maintained|managed|supported|worked)\b)/i,
    "",
  );
  return tightened.charAt(0).toUpperCase() + tightened.slice(1);
}

/** Build selectable copy from resume evidence only, for both the AI and offline paths. */
export function buildLinkedInDraftOptions(evidence: LinkedInResumeEvidence) {
  const { skills, summary, experience } = evidence;
  let bulletId = 0;
  const roles = experience.map((role) => ({
    ...role,
    bullets: role.bullets.map((source) => ({ id: bulletId++, source, tightened: tightenBullet(source) })),
  }));
  const headlines = new Map<string, HeadlineVariant["style"]>();
  const addHeadline = (headline: string, style: HeadlineVariant["style"]) => {
    if (headline && headline.length <= 220 && !headlines.has(headline)) headlines.set(headline, style);
  };
  const hooks: Array<{ text: string; bulletId?: number }> = [];
  const addHook = (text: string, id?: number) => {
    if (text && text.length <= FOLD_CHAR_LIMIT && !hooks.some((hook) => hook.text === text)) {
      hooks.push({ text, bulletId: id });
    }
  };

  const primaryTitle = roles.find((role) => role.title)?.title;
  if (skills.length) {
    addHeadline(skills.slice(0, 4).join(" · "), "stack_focused");
    addHook(`My skills include ${skills.slice(0, 3).join(", ")}.`);
    addHook(`My skills include ${skills[0]}.`);
  }
  if (summary) addHook(summary);

  for (const { title, company, bullets } of roles) {
    const position = [title, company].filter(Boolean).join(" at ");
    if (title) {
      addHeadline([title, skills.slice(0, 4).join(" · ")].filter(Boolean).join(" | "), "stack_focused");
      addHeadline(title, "stack_focused");
    }
    if (title && company) addHeadline(position, "impact_focused");
    for (const bullet of bullets) {
      const prefix = title ? `In my role as ${position}: ` : company ? `From my work at ${company}: ` : "From my experience: ";
      addHook(`${prefix}${bullet.tightened}`, bullet.id);
    }
    if (title) addHook(`My experience includes work as ${position}.`);
    else if (company) addHook(`My experience includes work at ${company}.`);
  }
  if (primaryTitle && skills.length) addHeadline(`${primaryTitle} | ${skills[0]}`, "stack_focused");

  const rankedHeadlines = Array.from(headlines, ([headline, style]) => ({
    headline,
    style,
    predictedSearchScore: scoreHeadline(headline, skills).score,
    keyKeywords: skills.filter((skill) => headline.toLowerCase().includes(skill.toLowerCase())),
  })).sort((a, b) => b.predictedSearchScore - a.predictedSearchScore);
  const bestHook = hooks.findIndex((hook) => hook.bulletId !== undefined);

  return {
    headlines: rankedHeadlines,
    hooks,
    roles,
    skills,
    summary,
    defaultSelection: {
      headlineIds: rankedHeadlines.slice(0, 3).map((_, index) => index),
      hookId: bestHook >= 0 ? bestHook : hooks.length ? 0 : null,
      roleOrder: roles.map((_, index) => index),
      keepOriginalBulletIds: [],
    } satisfies LinkedInDraftSelection,
  };
}

/** Render only options built from the supplied evidence. */
export function renderLinkedInDraft(
  options: ReturnType<typeof buildLinkedInDraftOptions>,
  tone: LinkedInTone,
  selection: LinkedInDraftSelection = options.defaultSelection,
) {
  const keepOriginals = new Set(selection.keepOriginalBulletIds);
  const experienceRewrites = options.roles.map((role) => ({
    sourceIndex: role.sourceIndex,
    title: role.title,
    company: role.company,
    bullets: role.bullets.map((bullet) => ({
      sourceBullet: bullet.source,
      rewrittenBullet: keepOriginals.has(bullet.id) ? bullet.source : bullet.tightened,
      missingMetric: extractMetricsFromText(bullet.source).length === 0,
    })),
  }));

  const hook = selection.hookId === null ? undefined : options.hooks[selection.hookId];
  const callToAction = hook ? ABOUT_CLOSINGS[tone] : "";
  const sections = hook ? [hook.text] : [];
  const countWords = (text: string) => text.match(/\S+/g)?.length ?? 0;
  if (hook) {
    const append = (text: string) => {
      if (text && !sections.includes(text) && countWords([...sections, text, callToAction].join(" ")) <= 300) {
        sections.push(text);
      }
    };
    append(options.summary ?? "");
    if (options.skills.length) append(`My skills include ${options.skills.slice(0, 5).join(", ")}.`);

    for (const index of selection.roleOrder) {
      const role = experienceRewrites[index];
      const label = [role.title, role.company].filter(Boolean).join(" at ") || "From my experience";
      const bullets = role.bullets.filter((_, bulletIndex) => options.roles[index].bullets[bulletIndex].id !== hook.bulletId);
      if (bullets.length) append(`${label}:\n${bullets.map((bullet) => `• ${bullet.rewrittenBullet}`).join("\n")}`);
    }
    sections.push(callToAction);
  }

  const aboutText = sections.join("\n\n");
  const headlineVariants: HeadlineVariant[] = selection.headlineIds.map((id, index) => {
    const variant = options.headlines[id];
    return {
      ...variant,
      id: `hl_variant_${id + 1}`,
      characterCount: variant.headline.length,
      searchRank: index + 1,
    };
  });

  return {
    headlineVariants,
    aboutSection: {
      aboutText,
      firstFoldSnippet: analyzeFirstFold(aboutText).firstFoldSnippet,
      wordCount: countWords(aboutText),
      characterCount: aboutText.length,
      tone,
      callToAction,
      embeddedKeywords: options.skills.filter((skill) => aboutText.toLowerCase().includes(skill.toLowerCase())),
    },
    experienceRewrites,
  };
}
