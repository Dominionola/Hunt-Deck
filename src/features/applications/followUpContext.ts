import type { PipelineApplication } from "./types";
import type { ResumeParsedData } from "@/lib/validations/resume";
import type { DashboardUser } from "@/lib/validations/dashboard";
import type { FollowUpGenerationContext } from "@/services/ai/followUpGenerator";

function isSafeHttpUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Builds grounded follow-up generation context from the signed-in user,
 * their primary parsed resume, and the target pipeline application.
 */
export function buildFollowUpContext(input: {
  application: PipelineApplication;
  user?: Pick<DashboardUser, "name" | "email"> | null;
  parsedResume?: ResumeParsedData | null;
  customHook?: string;
}): FollowUpGenerationContext {
  const { application, user, parsedResume, customHook } = input;

  const candidateName =
    parsedResume?.fullName?.trim() ||
    user?.name?.trim() ||
    user?.email?.split("@")[0]?.trim() ||
    "Candidate";

  const portfolioUrl =
    parsedResume?.projects?.map((project) => isSafeHttpUrl(project.url)).find((url): url is string => Boolean(url)) ??
    isSafeHttpUrl(parsedResume?.linkedinUrl);

  const resumeSkills = (parsedResume?.skills ?? []).map((s) => s.trim()).filter(Boolean);
  const appTags = (application.tags ?? [])
    .map((t) => t.trim())
    .filter((t) => t && t.toLowerCase() !== "target role");

  const resumeSkillSet = new Set(resumeSkills.map((s) => s.toLowerCase()));
  const matchedSkills = appTags.filter((tag) => resumeSkillSet.has(tag.toLowerCase()));
  const highlightSkills = (matchedSkills.length > 0 ? matchedSkills : resumeSkills.length > 0 ? resumeSkills : appTags).slice(0, 2);

  const trimmedCustomHook = customHook?.trim();
  const technicalInsightHook = trimmedCustomHook
    ? trimmedCustomHook
    : highlightSkills.length > 0
      ? `applying ${highlightSkills.join(" and ")} to ${application.role} priorities`
      : `${application.role} priorities at ${application.company}`;

  const interviewTopicsDiscussed =
    application.interviewDate || application.stage === "interviewing"
      ? highlightSkills.length > 0
        ? highlightSkills
        : undefined
      : undefined;

  return {
    candidateName,
    candidateEmail: application.contact?.email?.trim() || undefined,
    companyName: application.company,
    roleTitle: application.role,
    contactName: application.contact?.name?.trim() || undefined,
    appliedDate: application.appliedDate,
    technicalInsightHook,
    portfolioUrl,
    interviewTopicsDiscussed,
  };
}
