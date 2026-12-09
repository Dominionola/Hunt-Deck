import { db } from "@/lib/db";
import type { ResumeParsedData } from "@/lib/validations/resume";
import type { SupervisedApplyReport } from "@/lib/validations/supervisedApply";
import { runSupervisedApply } from "@/services/apply/tinyfishApplyService";
import { isSafePublicHttpUrl } from "@/services/jobs/externalJobExtractor";
import {
  mapAtsFormFields,
  type AtsPlatform,
  type UnmappedDomField,
} from "./atsFormMapper";
import { auditSubmissionQualityGate } from "./playwrightWorker";
import type { CanApplyCheckResult } from "./reputationGuard";

const DAILY_QUOTA = 15;
const COOLDOWN_SECONDS = 180;
const COMPANY_COOLDOWN_DAYS = 30;

export function detectAtsPlatformFromUrl(applicationUrl: string): AtsPlatform {
  try {
    const host = new URL(applicationUrl).hostname.toLowerCase();
    if (host.includes("greenhouse.io")) return "greenhouse";
    if (host.includes("lever.co")) return "lever";
    if (host.includes("ashbyhq.com")) return "ashby";
    if (host.includes("myworkdayjobs.com") || host.includes("workday.com")) return "workday";
    if (host.includes("bamboohr.com")) return "bamboohr";
  } catch {
    // Fall through to "other"
  }
  return "other";
}

function buildStandardAtsFieldBlueprint(platform: AtsPlatform): UnmappedDomField[] {
  const base: UnmappedDomField[] =
    platform === "greenhouse"
      ? [
          { id: "first_name", label: "First Name", type: "text", required: true },
          { id: "last_name", label: "Last Name", type: "text", required: true },
        ]
      : [{ id: "name", label: "Full Name", type: "text", required: true }];

  return [
    ...base,
    { id: "email", label: "Email", type: "email", required: true },
    { id: "phone", label: "Phone", type: "phone", required: false },
    { id: "resume", label: "Resume", type: "file", required: true },
    { id: "linkedin", label: "LinkedIn Profile", type: "text", required: false },
    { id: "github", label: "Portfolio / GitHub", type: "text", required: false },
    { id: "cover_letter", label: "Cover Letter", type: "textarea", required: false },
  ];
}

/**
 * Evaluates reputation pacing limits from persisted PostgreSQL Application records.
 */
export async function checkDbReputationGuard(
  userId: string,
  companyName: string,
  now = Date.now()
): Promise<CanApplyCheckResult> {
  const thirtyDaysAgo = new Date(now - COMPANY_COOLDOWN_DAYS * 24 * 3600 * 1000);
  const recentApplied = await db.application.findMany({
    where: {
      userId,
      status: "APPLIED",
      appliedAt: { gte: thirtyDaysAgo },
    },
    orderBy: { appliedAt: "desc" },
    select: {
      appliedAt: true,
      job: { select: { company: true } },
    },
  });

  const oneDayAgoMs = now - 24 * 3600 * 1000;
  const last24h = recentApplied.filter(
    (app) => app.appliedAt && app.appliedAt.getTime() >= oneDayAgoMs
  );
  const remainingDailyQuota = Math.max(0, DAILY_QUOTA - last24h.length);

  if (last24h.length >= DAILY_QUOTA) {
    return {
      allowed: false,
      reason: `Daily application limit reached (${DAILY_QUOTA}/day). Cooldown resets in 24 hours to protect recruiter reputation.`,
      remainingDailyQuota: 0,
    };
  }

  const latestApplied = recentApplied[0]?.appliedAt;
  if (latestApplied) {
    const elapsedSeconds = Math.floor((now - latestApplied.getTime()) / 1000);
    if (elapsedSeconds >= 0 && elapsedSeconds < COOLDOWN_SECONDS) {
      const remaining = COOLDOWN_SECONDS - elapsedSeconds;
      return {
        allowed: false,
        reason: `Pacing cooldown active. Please wait ${remaining}s before submitting another application.`,
        remainingDailyQuota,
        cooldownRemainingSeconds: remaining,
      };
    }
  }

  const normalizedCompany = companyName.trim().toLowerCase();
  const sameCompany = recentApplied.find(
    (app) => app.job.company.trim().toLowerCase() === normalizedCompany
  );
  if (sameCompany?.appliedAt) {
    const daysAgo = Math.max(
      0,
      Math.floor((now - sameCompany.appliedAt.getTime()) / (24 * 3600 * 1000))
    );
    return {
      allowed: false,
      reason: `Already applied to ${companyName} ${daysAgo} day(s) ago. 30-day cooldown active to prevent spam flagging.`,
      remainingDailyQuota,
      companyLastAppliedDaysAgo: daysAgo,
    };
  }

  return {
    allowed: true,
    remainingDailyQuota,
  };
}

export interface OrchestrateSupervisedApplyInput {
  userId: string;
  userEmail: string;
  userName?: string | null;
  applicationId?: string;
  applicationUrl: string;
  company: string;
  role: string;
  parsedResume: Partial<ResumeParsedData>;
  resumeFileUrl?: string | null;
  resumeScore?: number | null;
  coverLetterText?: string | null;
}

export type OrchestrateSupervisedApplyOutcome =
  | { allowed: false; status: 429; error: string }
  | { allowed: true; configured: boolean; report: SupervisedApplyReport };

export async function orchestrateSupervisedApply(
  input: OrchestrateSupervisedApplyInput
): Promise<OrchestrateSupervisedApplyOutcome> {
  if (!isSafePublicHttpUrl(input.applicationUrl)) {
    return {
      allowed: true,
      configured: false,
      report: {
        status: "FAILED",
        mode: "preflight_audit",
        qualityGatePassed: false,
        fieldsFilled: [],
        unansweredQuestions: [],
        verificationRequired: false,
        summary: "Blocked non-public or invalid application URL.",
        portalUrl: input.applicationUrl,
        ranAt: new Date().toISOString(),
      },
    };
  }

  const reputation = await checkDbReputationGuard(input.userId, input.company);
  if (!reputation.allowed) {
    return {
      allowed: false,
      status: 429,
      error: reputation.reason ?? "Application pacing limit active.",
    };
  }

  const platform = detectAtsPlatformFromUrl(input.applicationUrl);
  const candidateName =
    input.parsedResume.fullName?.trim() ||
    input.userName?.trim() ||
    input.userEmail.split("@")[0] ||
    "Candidate";
  const candidateEmail = input.parsedResume.email?.trim() || input.userEmail;

  const mapping = mapAtsFormFields(
    platform,
    buildStandardAtsFieldBlueprint(platform),
    {
      ...input.parsedResume,
      fullName: candidateName,
      email: candidateEmail,
      resumeFilePath: input.resumeFileUrl ?? undefined,
      coverLetterText: input.coverLetterText ?? undefined,
    },
    input.resumeFileUrl ?? undefined,
    input.coverLetterText ?? undefined,
    "",
    input.role,
    input.company
  );

  const effectiveScore = typeof input.resumeScore === "number" ? input.resumeScore : 85;
  const hasCoverLetter = Boolean(input.coverLetterText && input.coverLetterText.trim().length > 20);
  const qualityGate = auditSubmissionQualityGate(mapping, effectiveScore, hasCoverLetter);

  const mappedFieldNames = mapping.fields
    .filter((f) => f.value && f.value.trim().length > 0)
    .map((f) => f.label);

  const tinyfish = await runSupervisedApply({
    applicationUrl: input.applicationUrl,
    company: input.company,
    role: input.role,
    candidate: {
      fullName: candidateName,
      email: candidateEmail,
      phone: input.parsedResume.phone || undefined,
      location: input.parsedResume.location || undefined,
    },
  });

  if (tinyfish.configured) {
    const mergedQuestions = [...new Set([...tinyfish.report.unansweredQuestions, ...qualityGate.violations])].slice(0, 30);
    return {
      allowed: true,
      configured: true,
      report: {
        ...tinyfish.report,
        mode: "tinyfish",
        qualityGatePassed: qualityGate.passed,
        unansweredQuestions: mergedQuestions,
        status:
          tinyfish.report.status === "READY_FOR_REVIEW" && mergedQuestions.length > 0
            ? "NEEDS_INPUT"
            : tinyfish.report.status,
      },
    };
  }

  return {
    allowed: true,
    configured: false,
    report: {
      status: qualityGate.passed ? "READY_FOR_REVIEW" : "NEEDS_INPUT",
      mode: "preflight_audit",
      qualityGatePassed: qualityGate.passed,
      fieldsFilled: mappedFieldNames,
      unansweredQuestions: qualityGate.violations.slice(0, 30),
      verificationRequired: false,
      summary: qualityGate.passed
        ? `ATS Pre-Flight Audit passed (${mappedFieldNames.length} standard ${platform} fields ready; ${reputation.remainingDailyQuota} daily quota remaining). Live browser pre-fill requires TINYFISH_API_KEY.`
        : `ATS Pre-Flight Audit flagged ${qualityGate.violations.length} item(s) before portal submission.`,
      portalUrl: input.applicationUrl,
      ranAt: new Date().toISOString(),
    },
  };
}
