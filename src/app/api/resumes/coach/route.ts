import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { verifySameOrigin } from "@/lib/security/originCheck";
import { callStructuredJsonWithFailover } from "@/services/ai/geminiWriter";
import { verifyNoHallucinations } from "@/services/ai/factChecker";
import {
  condenseForOnePage,
  evaluateResumeHireability,
  isBulletQuantified,
} from "@/services/parsing/hireabilityScorer";
import { resumeParsedDataSchema, type ResumeParsedData } from "@/lib/validations/resume";
import {
  assertSafeLlmIntake,
  MaliciousPromptInjectionError,
} from "@/lib/security/promptInjection";

const coachRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("bullet"),
    roleTitle: z.string().min(1).max(160),
    company: z.string().min(1).max(160),
    bullet: z.string().min(3).max(1000),
    metricContext: z.string().max(400).optional(),
    parsedData: resumeParsedDataSchema.optional(),
  }),
  z.object({
    mode: z.literal("summary"),
    parsedData: resumeParsedDataSchema,
    targetRole: z.string().max(160).optional(),
  }),
  z.object({
    mode: z.literal("bulk"),
    parsedData: resumeParsedDataSchema,
    targetRole: z.string().max(160).optional(),
  }),
  z.object({
    mode: z.literal("draft_entry"),
    entryType: z.enum(["role", "project"]),
    title: z.string().min(1).max(160),
    organization: z.string().max(160).optional(),
    startDate: z.string().max(60).optional(),
    endDate: z.string().max(60).optional(),
    isCurrent: z.boolean().optional(),
    url: z.string().max(300).optional(),
    rawNotes: z.string().min(10).max(3000),
    parsedData: resumeParsedDataSchema.optional(),
  }),
]);

const draftRoleResponseSchema = z.object({
  bullets: z.array(z.string().min(10)).min(2).max(5),
  extractedSkills: z.array(z.string()).default([]),
  rationale: z.string().min(5),
});

const draftProjectResponseSchema = z.object({
  description: z.string().min(20),
  technologies: z.array(z.string()).default([]),
  rationale: z.string().min(5),
});

const bulkCoachResponseSchema = z.object({
  rewrittenSummary: z.string().optional(),
  bulletRewrites: z.array(
    z.object({
      roleIndex: z.number().int().min(0),
      bulletIndex: z.number().int().min(0),
      rewrittenBullet: z.string().min(10),
      followUpQuestion: z.string().optional(),
      rationale: z.string().min(5),
    })
  ),
  projectRewrites: z
    .array(
      z.object({
        projectIndex: z.number().int().min(0),
        rewrittenDescription: z.string().min(15),
        rationale: z.string().min(5),
      })
    )
    .optional(),
});

const bulletCoachResponseSchema = z.object({
  rewrittenBullet: z.string().min(10),
  followUpQuestion: z.string().optional(),
  rationale: z.string().min(5),
});

const summaryCoachResponseSchema = z.object({
  rewrittenSummary: z.string().min(30),
  rationale: z.string().min(5),
});

async function callGeminiJson<T>(prompt: string, schema: z.ZodType<T>): Promise<T> {
  const result = await callStructuredJsonWithFailover({
    prompt,
    schema,
    temperature: 0.2,
    timeoutMs: 20_000,
  });
  return result.data;
}

export async function POST(request: Request) {
  const originError = verifySameOrigin(request);
  if (originError) return originError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body: unknown = await request.json();
    const parsed = coachRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid coach request payload." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Pre-LLM Guard: verify safe intake parameters and block malicious prompt injections
    const data = parsed.data;
    if (data.mode === "bullet") {
      assertSafeLlmIntake(data.bullet, { context: "coach_bullet" });
      if (data.metricContext) assertSafeLlmIntake(data.metricContext, { context: "coach_metricContext" });
      assertSafeLlmIntake(data.roleTitle, { context: "coach_roleTitle" });
      assertSafeLlmIntake(data.company, { context: "coach_company" });
    } else if (data.mode === "draft_entry") {
      assertSafeLlmIntake(data.rawNotes, { context: "coach_rawNotes" });
      assertSafeLlmIntake(data.title, { context: "coach_title" });
      if (data.organization) assertSafeLlmIntake(data.organization, { context: "coach_organization" });
    } else if (data.mode === "summary" || data.mode === "bulk") {
      if (data.targetRole) assertSafeLlmIntake(data.targetRole, { context: "coach_targetRole" });
      if (data.parsedData.summary) assertSafeLlmIntake(data.parsedData.summary, { context: "coach_summary" });
      for (const exp of data.parsedData.experience || []) {
        for (const b of exp.bullets || []) {
          assertSafeLlmIntake(b, { context: "coach_experience_bullet" });
        }
      }
    }

    if (parsed.data.mode === "bullet") {
      const { roleTitle, company, bullet, metricContext } = parsed.data;
      const prompt = `You are a senior tech recruiter and resume coach.
Rewrite the following resume bullet using the Google X-Y-Z formula (Action Verb + Task + Measurable Result).

STRICT ANTI-HALLUCINATION RULES:
- Never invent numbers, percentages, user counts, or outcomes not present in the original bullet or the candidate's metric context.
- Remove weak/tutorial phrasing (e.g. "guided project", "worked on", "on a freelance basis") and lead with a strong engineering action verb.
- Keep it concise (1-2 lines, max 220 characters).
- If no metric is present in either the bullet or metricContext, still improve the verb/clarity and include a specific "followUpQuestion" asking the candidate for one concrete metric they could add (e.g. latency, users, endpoints, stores, or time saved).

Role: ${roleTitle} at ${company}
Original bullet: ${bullet}
Candidate metric context: ${metricContext?.trim() || "None provided"}

Return JSON matching:
{
  "rewrittenBullet": "string",
  "followUpQuestion": "string (optional)",
  "rationale": "short 1-sentence explanation of what improved"
}`;

      const result = await callGeminiJson(prompt, bulletCoachResponseSchema);
      const sourceForCheck = parsed.data.parsedData ?? {
        fullName: "Candidate",
        skills: [],
        experience: [{ company, title: roleTitle, startDate: "2024", isCurrent: true, bullets: [bullet] }],
        education: [],
        projects: [],
      };
      const factCheck = verifyNoHallucinations(
        sourceForCheck,
        result.rewrittenBullet,
        metricContext ?? ""
      );
      return NextResponse.json(
        { success: true, mode: "bullet", ...result, factCheck },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (parsed.data.mode === "summary") {
      const { parsedData, targetRole } = parsed.data;
      const verifiedBullets = (parsedData.experience ?? [])
        .flatMap((e) => e.bullets.map((b) => `${e.title} @ ${e.company}: ${b}`))
        .slice(0, 12)
        .join("\n");

      const prompt = `You are a senior tech recruiter and resume coach.
Write a crisp 2-3 sentence professional resume summary (max 380 characters) for this candidate.

STRICT ANTI-HALLUCINATION RULES:
- Use ONLY verified skills, roles, education, and metrics from the candidate data below.
- Highlight their strongest verified quantified win if one exists.
- Never invent metrics, years, or technologies not listed.

Target Role: ${targetRole?.trim() || "Full-Stack / Software Developer"}
Skills: ${(parsedData.skills ?? []).slice(0, 18).join(", ")}
Verified Experience Highlights:
${verifiedBullets || "No experience bullets provided"}

Return JSON matching:
{
  "rewrittenSummary": "string",
  "rationale": "short 1-sentence explanation"
}`;

      const result = await callGeminiJson(prompt, summaryCoachResponseSchema);
      const factCheck = verifyNoHallucinations(parsedData, result.rewrittenSummary);
      return NextResponse.json(
        { success: true, mode: "summary", ...result, factCheck },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (parsed.data.mode === "draft_entry") {
      const { entryType, title, organization, rawNotes, parsedData } = parsed.data;
      if (entryType === "role") {
        const prompt = `You are a senior tech recruiter and resume coach.
Convert the candidate's plain-English notes about their work into 3-4 crisp, recruiter-ready resume bullets using the Google X-Y-Z formula (Action Verb + Task + Measurable Scope/Result).

STRICT ANTI-HALLUCINATION RULES:
- Use ONLY facts, features, technologies, and numbers present in the candidate's notes.
- Count verifiable deliverables/components explicitly described in the notes (e.g., "3-stage pipeline", "5 API endpoints", "PDF and DOCX export") without inventing unverified percentages or user counts.
- Lead every bullet with a strong engineering action verb.

Role: ${title}${organization ? ` at ${organization}` : ""}
Candidate Notes:
${rawNotes}

Return JSON matching:
{
  "bullets": ["string", ...],
  "extractedSkills": ["string", ...],
  "rationale": "short 1-sentence explanation"
}`;
        const result = await callGeminiJson(prompt, draftRoleResponseSchema);
        const sourceForCheck = parsedData ?? {
          fullName: "Candidate",
          skills: result.extractedSkills,
          experience: [],
          education: [],
          projects: [],
        };
        const factCheck = verifyNoHallucinations(
          sourceForCheck,
          result.bullets.join(" "),
          rawNotes
        );
        return NextResponse.json(
          { success: true, mode: "draft_entry", entryType: "role", ...result, factCheck },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      const prompt = `You are a senior tech recruiter and resume coach.
Convert the candidate's plain-English notes about their project into a crisp, high-impact 2-3 sentence resume project description (max 340 chars) and extract the core technologies used.

STRICT ANTI-HALLUCINATION RULES:
- Use ONLY facts, features, technologies, and numbers present in the candidate's notes.
- Highlight concrete technical architecture and countable deliverables/features from the notes without inventing unverified user counts or revenue.

Project Name: ${title}
Candidate Notes:
${rawNotes}

Return JSON matching:
{
  "description": "string",
  "technologies": ["string", ...],
  "rationale": "short 1-sentence explanation"
}`;
      const result = await callGeminiJson(prompt, draftProjectResponseSchema);
      const sourceForCheck = parsedData ?? {
        fullName: "Candidate",
        skills: result.technologies,
        experience: [],
        education: [],
        projects: [],
      };
      const factCheck = verifyNoHallucinations(sourceForCheck, result.description, rawNotes);
      return NextResponse.json(
        { success: true, mode: "draft_entry", entryType: "project", ...result, factCheck },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // mode === "bulk": apply 1-page focus + rewrite all visible weak bullets + upgrade summary
    const { parsedData, targetRole } = parsed.data;
    const beforeReport = evaluateResumeHireability(parsedData);

    // Stop guard: if the resume is already optimal, do not suggest churn that could downgrade it
    if (beforeReport.isOptimal) {
      return NextResponse.json(
        {
          success: true,
          mode: "bulk",
          alreadyOptimal: true,
          beforeScore: beforeReport.overallScore,
          beforeTier: beforeReport.rankTier,
          afterScore: beforeReport.overallScore,
          afterTier: beforeReport.rankTier,
          summaryChange: null,
          hiddenRoles: [],
          mergedRoleCount: 0,
          condensedExperience: parsedData.experience,
          cleanedSkills: parsedData.skills,
          bulletRewrites: [],
          projectRewrites: [],
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    const condensed: ResumeParsedData =
      beforeReport.recommendedPageCount === 1 ? condenseForOnePage(parsedData) : { ...parsedData };

    const condensedReport = evaluateResumeHireability(condensed);
    const targetBullets = condensedReport.weakBullets.slice(0, 15);

    const bulletsPromptList = targetBullets
      .map(
        (w) =>
          `{"roleIndex": ${w.roleIndex}, "bulletIndex": ${w.bulletIndex}, "role": "${w.roleTitle} @ ${w.company}", "bullet": ${JSON.stringify(w.bullet)}, "issue": ${JSON.stringify(w.reason)}}`
      )
      .join("\n");

    const visibleProjects = (condensed.projects ?? [])
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => !p.hidden);

    const projectsPromptList = visibleProjects
      .map(
        ({ p, idx }) =>
          `{"projectIndex": ${idx}, "name": ${JSON.stringify(p.name)}, "description": ${JSON.stringify(p.description)}, "tech": ${JSON.stringify(p.technologies)}}`
      )
      .join("\n");

    const verifiedHighlights = (parsedData.experience ?? [])
      .flatMap((e) => e.bullets.map((b) => `${e.title} @ ${e.company}: ${b}`))
      .slice(0, 15)
      .join("\n");

    const bulkPrompt = `You are a senior tech recruiter and resume coach.
Your goal is to upgrade this resume to Interview-Ready quality (85+/100) in ONE clean pass.
Rewrite the summary, ALL flagged bullets, and project descriptions using the Google X-Y-Z formula (Action Verb + Task + Measurable Scope/Result).

STRICT ANTI-HALLUCINATION RULES:
- NEVER invent unverified percentages, user counts, latency numbers, or revenue.
- DO count verifiable items explicitly named in the candidate's own text! Examples:
  * "Python Flask API, PostgreSQL and Redis" -> "3-service stack (Flask, PostgreSQL, Redis)"
  * "GemSolar and Aeden" -> "2 production web applications (GemSolar, Aeden)"
  * "videos, schedules, events and scripture" -> "4 content modules"
  * "Cloudflare Workers, D1, R2, Access, AWS MediaConvert, FFmpeg" -> "6 cloud/media services"
- Always carry over the candidate's strongest verified metrics (e.g. 91% cost reduction, $5,000 to $458, 100+ assets) into the Summary!
- Remove weak/tutorial phrasing (e.g. "guided project", "on a freelance basis", "worked on") and lead with strong engineering action verbs.
- If a bullet still lacks any countable scope or metric, include a short "followUpQuestion" asking what real metric the candidate can add.

Target Role: ${targetRole?.trim() || "Full-Stack / Software Developer"}
Current Summary: ${parsedData.summary || "None"}
Skills: ${(condensed.skills ?? []).slice(0, 22).join(", ")}
Verified Experience:
${verifiedHighlights}

Flagged Bullets to Rewrite (return exact roleIndex and bulletIndex for each):
${bulletsPromptList || "None"}

Projects to Upgrade with Verifiable Scope:
${projectsPromptList || "None"}

Return JSON matching:
{
  "rewrittenSummary": "string (2-3 sentences max 380 chars, MUST include strongest verified metric from experience)",
  "bulletRewrites": [
    {
      "roleIndex": number,
      "bulletIndex": number,
      "rewrittenBullet": "string",
      "followUpQuestion": "string (optional)",
      "rationale": "string"
    }
  ],
  "projectRewrites": [
    {
      "projectIndex": number,
      "rewrittenDescription": "string",
      "rationale": "string"
    }
  ]
}`;

    const aiResult = await callGeminiJson(bulkPrompt, bulkCoachResponseSchema);

    // Build proposed bullets using exact experience indices preserved by hireabilityScorer
    const buildValidatedBullets = (
      rewrites: typeof aiResult.bulletRewrites,
      baseExperience: ResumeParsedData["experience"]
    ) =>
      rewrites
        .filter((rw) => {
          const orig = baseExperience[rw.roleIndex]?.bullets[rw.bulletIndex];
          if (!orig) return false;
          // Never drop an existing metric from an already-quantified bullet
          if (isBulletQuantified(orig) && !isBulletQuantified(rw.rewrittenBullet)) {
            return false;
          }
          return rw.rewrittenBullet.trim() !== orig.trim();
        })
        .map((rw) => {
          const originalBullet = baseExperience[rw.roleIndex]?.bullets[rw.bulletIndex] ?? "";
          const factCheck = verifyNoHallucinations(parsedData, rw.rewrittenBullet);
          return {
            roleIndex: rw.roleIndex,
            bulletIndex: rw.bulletIndex,
            company: baseExperience[rw.roleIndex]?.company ?? "",
            roleTitle: baseExperience[rw.roleIndex]?.title ?? "",
            originalBullet,
            rewrittenBullet: rw.rewrittenBullet,
            followUpQuestion: rw.followUpQuestion,
            rationale: rw.rationale,
            factCheck,
          };
        });

    let validatedBulletRewrites = buildValidatedBullets(
      aiResult.bulletRewrites,
      condensed.experience
    );

    const applyBulletsToExp = (
      baseExperience: ResumeParsedData["experience"],
      rewrites: typeof validatedBulletRewrites
    ) =>
      baseExperience.map((exp, rIdx) => ({
        ...exp,
        bullets: exp.bullets.map((b, bIdx) => {
          const match = rewrites.find(
            (rw) => rw.roleIndex === rIdx && rw.bulletIndex === bIdx
          );
          return match ? match.rewrittenBullet : b;
        }),
      }));

    let proposedExperience = applyBulletsToExp(condensed.experience, validatedBulletRewrites);

    const validatedProjectRewrites = (aiResult.projectRewrites ?? [])
      .filter((pr) => {
        const orig = condensed.projects[pr.projectIndex]?.description;
        if (!orig) return false;
        if (isBulletQuantified(orig) && !isBulletQuantified(pr.rewrittenDescription)) {
          return false;
        }
        return pr.rewrittenDescription.trim() !== orig.trim();
      })
      .map((pr) => {
        const originalDesc = condensed.projects[pr.projectIndex]?.description ?? "";
        return {
          projectIndex: pr.projectIndex,
          name: condensed.projects[pr.projectIndex]?.name ?? "",
          originalDescription: originalDesc,
          rewrittenDescription: pr.rewrittenDescription,
          rationale: pr.rationale,
        };
      });

    const proposedProjects = (condensed.projects ?? []).map((p, idx) => {
      const match = validatedProjectRewrites.find((pr) => pr.projectIndex === idx);
      return match ? { ...p, description: match.rewrittenDescription } : p;
    });

    // Summary regression guard: skip rewriting if summary already scores 100, and never drop an existing metric
    const origSummary = (parsedData.summary ?? "").trim();
    const candidateSummary = aiResult.rewrittenSummary?.trim() ?? "";
    const keepSummaryRewrite =
      beforeReport.dimensions.summaryAndStructure < 100 &&
      Boolean(candidateSummary) &&
      candidateSummary !== origSummary &&
      (isBulletQuantified(candidateSummary) || !isBulletQuantified(origSummary));

    const proposedSummary = keepSummaryRewrite ? candidateSummary : condensed.summary;

    // Pass 2: If Impact & Metrics is still below 90, push factual countable scope on remaining unquantified bullets
    const pass1Parsed: ResumeParsedData = {
      ...condensed,
      summary: proposedSummary,
      experience: proposedExperience,
      projects: proposedProjects,
    };
    const pass1Report = evaluateResumeHireability(pass1Parsed);
    const remainingUnquantified = pass1Report.weakBullets.filter(
      (w) => !isBulletQuantified(w.bullet)
    );

    if (pass1Report.dimensions.quantifiedImpact < 90 && remainingUnquantified.length > 0) {
      const pass2List = remainingUnquantified
        .slice(0, 12)
        .map(
          (w) =>
            `{"roleIndex": ${w.roleIndex}, "bulletIndex": ${w.bulletIndex}, "role": "${w.roleTitle} @ ${w.company}", "bullet": ${JSON.stringify(w.bullet)}}`
        )
        .join("\n");

      const pass2Prompt = `You are a strict Google X-Y-Z resume editor.
The bullets below STILL have zero digits, so the candidate's Impact & Metrics score did not increase.
Rewrite each bullet so it includes an explicit numeric digit (e.g. 2, 3, 4) counting ONLY the real services, apps, modules, integrations, endpoints, or containers explicitly described in that bullet (never invent fake percentages or user numbers).
Start every bullet with a strong past-tense engineering verb (Architected, Built, Containerized, Engineered, Integrated, Deployed, Delivered, Automated).

Bullets to quantify with factual scope:
${pass2List}

Return JSON matching:
{
  "bulletRewrites": [
    {
      "roleIndex": number,
      "bulletIndex": number,
      "rewrittenBullet": "string",
      "followUpQuestion": "string (optional)",
      "rationale": "string"
    }
  ]
}`;

      const pass2Schema = z.object({
        bulletRewrites: bulkCoachResponseSchema.shape.bulletRewrites,
      });

      try {
        const pass2Result = await callGeminiJson(pass2Prompt, pass2Schema);
        const pass2Validated = buildValidatedBullets(
          pass2Result.bulletRewrites,
          condensed.experience
        );
        // Merge Pass 2 rewrites into validatedBulletRewrites (preferring Pass 2 when it adds a metric)
        const mergedMap = new Map<string, (typeof validatedBulletRewrites)[number]>();
        for (const item of validatedBulletRewrites) {
          mergedMap.set(`${item.roleIndex}-${item.bulletIndex}`, item);
        }
        for (const item of pass2Validated) {
          const key = `${item.roleIndex}-${item.bulletIndex}`;
          const prev = mergedMap.get(key);
          if (!prev || (isBulletQuantified(item.rewrittenBullet) && !isBulletQuantified(prev.rewrittenBullet))) {
            mergedMap.set(key, item);
          }
        }
        validatedBulletRewrites = Array.from(mergedMap.values());
        proposedExperience = applyBulletsToExp(condensed.experience, validatedBulletRewrites);
      } catch {
        // Keep Pass 1 rewrites if Pass 2 fails
      }
    }

    const proposedParsedData: ResumeParsedData = {
      ...condensed,
      summary: proposedSummary,
      experience: proposedExperience,
      projects: proposedProjects,
    };

    const afterReport = evaluateResumeHireability(proposedParsedData);

    // Non-regression guard: if the net result would not improve or maintain the score, return no changes
    if (afterReport.overallScore < beforeReport.overallScore) {
      return NextResponse.json(
        {
          success: true,
          mode: "bulk",
          alreadyOptimal: beforeReport.overallScore >= 85,
          beforeScore: beforeReport.overallScore,
          beforeTier: beforeReport.rankTier,
          afterScore: beforeReport.overallScore,
          afterTier: beforeReport.rankTier,
          summaryChange: null,
          hiddenRoles: [],
          mergedRoleCount: 0,
          condensedExperience: parsedData.experience,
          cleanedSkills: parsedData.skills,
          bulletRewrites: [],
          projectRewrites: [],
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const hiddenRoles = condensed.experience
      .map((e, idx) => ({ idx, company: e.company, title: e.title, hidden: Boolean(e.hidden) }))
      .filter((e) => e.hidden && !parsedData.experience[e.idx]?.hidden);

    return NextResponse.json(
      {
        success: true,
        mode: "bulk",
        beforeScore: beforeReport.overallScore,
        beforeTier: beforeReport.rankTier,
        afterScore: afterReport.overallScore,
        afterTier: afterReport.rankTier,
        summaryChange: keepSummaryRewrite
          ? {
              before: origSummary,
              after: candidateSummary,
              factCheck: verifyNoHallucinations(parsedData, candidateSummary),
            }
          : null,
        hiddenRoles,
        mergedRoleCount: Math.max(0, parsedData.experience.length - condensed.experience.length),
        condensedExperience: condensed.experience,
        cleanedSkills: condensed.skills,
        bulletRewrites: validatedBulletRewrites,
        projectRewrites: validatedProjectRewrites,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof MaliciousPromptInjectionError || (err instanceof Error && err.name === "MaliciousPromptInjectionError")) {
      return NextResponse.json(
        {
          error: "Malicious prompt injection or prohibited instruction detected.",
          errorCode: "MALICIOUS_INPUT_BLOCKED",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    const message = err instanceof Error ? err.message : "Resume coach failed.";
    const status = message.includes("GEMINI_API_KEY") ? 503 : 500;
    return NextResponse.json(
      { error: message },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
