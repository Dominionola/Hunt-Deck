import type { ResumeParsedData } from "@/lib/validations/resume";
import { calculateTotalExperienceYears } from "@/services/parsing/hireabilityScorer";

export type PreApplyVerdict = "STRONG_APPLY" | "APPLY" | "STRETCH" | "SKIP";

export interface PreApplyCheck {
  id: string;
  label: string;
  status: "pass" | "caution" | "risk";
  detail: string;
}

export interface PreApplyEvaluation {
  verdict: PreApplyVerdict;
  ratingOutOf5: number; // 1.0 - 5.0
  headline: string;
  checks: PreApplyCheck[];
}

export interface PreApplyInput {
  jobTitle: string;
  company: string;
  description: string;
  location?: string;
  remoteType?: string;
  postedAt?: string | Date | null;
  mustHaveSkills: string[];
  senioritySignals?: string[];
  candidate: ResumeParsedData;
}

/**
 * Career-Ops inspired Pre-Apply Evaluation Gate:
 * Assesses seniority alignment, ghost-job / staleness risk, skill coverage,
 * and location fit BEFORE the user invests time tailoring and reaching out.
 */
export function evaluatePreApplyFit(input: PreApplyInput): PreApplyEvaluation {
  const checks: PreApplyCheck[] = [];
  let score = 5.0;

  const candidateYears = calculateTotalExperienceYears(input.candidate.experience ?? []);
  const candidateText = [
    input.candidate.summary ?? "",
    ...(input.candidate.skills ?? []),
    ...(input.candidate.experience ?? []).flatMap((e) => e.bullets ?? []),
  ]
    .join(" ")
    .toLowerCase();

  // 1. Seniority Reality Check
  const isPrincipalOrStaff = /\b(staff|principal|director|vp|head of)\b/i.test(input.jobTitle);
  const isSenior = /\bsenior\b|\bsr\.?\b/i.test(input.jobTitle);
  const yoeMatch = input.description.match(/(\d+)\+?\s*(?:years|yrs)\b/i);
  const requiredYears = yoeMatch ? Number(yoeMatch[1]) : isPrincipalOrStaff ? 7 : isSenior ? 5 : 1;

  if (candidateYears + 0.5 < requiredYears - 2) {
    score -= 1.4;
    checks.push({
      id: "seniority",
      label: "Seniority Stretch",
      status: "risk",
      detail: `Role signals ${requiredYears}+ yrs (${input.jobTitle}); your merged career span is ~${candidateYears} yrs.`,
    });
  } else if (candidateYears < requiredYears) {
    score -= 0.5;
    checks.push({
      id: "seniority",
      label: "Slight Seniority Stretch",
      status: "caution",
      detail: `Role asks for ~${requiredYears}+ yrs vs. your ~${candidateYears} yrs—lead with strongest quantified impact.`,
    });
  } else {
    checks.push({
      id: "seniority",
      label: "Seniority Match",
      status: "pass",
      detail: `Your ~${candidateYears} yrs aligns with ${input.jobTitle} expectations.`,
    });
  }

  // 2. Skill Coverage Check
  const mustHaves = input.mustHaveSkills ?? [];
  const matched = mustHaves.filter((s) => candidateText.includes(s.toLowerCase()));
  const skillRatio = mustHaves.length > 0 ? matched.length / mustHaves.length : 0.75;

  if (skillRatio < 0.45 && mustHaves.length >= 3) {
    score -= 1.5;
    checks.push({
      id: "skills",
      label: "Low Core Skill Coverage",
      status: "risk",
      detail: `Matched ${matched.length}/${mustHaves.length} must-have skills. High ATS rejection risk without upskilling.`,
    });
  } else if (skillRatio < 0.7 && mustHaves.length >= 2) {
    score -= 0.6;
    checks.push({
      id: "skills",
      label: "Partial Skill Coverage",
      status: "caution",
      detail: `Matched ${matched.length}/${mustHaves.length} must-have skills—review missing keyword chips before exporting.`,
    });
  } else {
    checks.push({
      id: "skills",
      label: "Strong Stack Alignment",
      status: "pass",
      detail:
        mustHaves.length > 0
          ? `Matched ${matched.length}/${mustHaves.length} core requirements.`
          : "Core stack aligns well with job description.",
    });
  }

  // 3. Ghost-Job & Staleness Check
  const isOpaqueCompany =
    /^[a-f0-9]{10,32}$/i.test(input.company.trim()) ||
    /confidential/i.test(input.company);
  let daysOld = 0;
  if (input.postedAt) {
    const postedDate = new Date(input.postedAt);
    if (!Number.isNaN(postedDate.getTime())) {
      daysOld = Math.max(0, Math.floor((Date.now() - postedDate.getTime()) / (1000 * 60 * 60 * 24)));
    }
  }

  if (isOpaqueCompany || daysOld > 45 || input.description.trim().length < 180) {
    score -= 0.9;
    checks.push({
      id: "ghost-risk",
      label: "Ghost / Staleness Signal",
      status: "caution",
      detail:
        daysOld > 45
          ? `Posted ~${daysOld} days ago—pair application with direct recruiter/team outreach.`
          : isOpaqueCompany
          ? "Opaque/confidential employer slug—verify company identity before investing deep time."
          : "Short/sparse job description—confirm role scope before prioritizing.",
    });
  } else {
    checks.push({
      id: "ghost-risk",
      label: "Active Posting Signal",
      status: "pass",
      detail: daysOld > 0 ? `Posted ${daysOld} day(s) ago with clear role details.` : "Clear posting details and active company identity.",
    });
  }

  // 4. Location / Remote Fit
  const isRemote =
    input.remoteType === "REMOTE_ONLY" || /remote/i.test(input.location ?? "") || /remote/i.test(input.jobTitle);
  const candidateLoc = (input.candidate.location ?? "").toLowerCase();
  const jobLoc = (input.location ?? "").toLowerCase();
  const usOnlyRestriction = /\b(us only|u\.s\. citizens?|must reside in the us|united states only)\b/i.test(
    input.description
  );

  if (usOnlyRestriction && candidateLoc && !/united states|usa|\bus\b/i.test(candidateLoc)) {
    score -= 1.2;
    checks.push({
      id: "location",
      label: "Work Authorization / Region Mismatch",
      status: "risk",
      detail: "Description specifies US-only residency or work authorization.",
    });
  } else if (isRemote || (jobLoc && candidateLoc && candidateLoc.includes(jobLoc))) {
    checks.push({
      id: "location",
      label: "Location Compatible",
      status: "pass",
      detail: isRemote ? "Remote-compatible role." : `Matches candidate location (${input.location}).`,
    });
  } else {
    score -= 0.4;
    checks.push({
      id: "location",
      label: "Confirm Location / Relocation",
      status: "caution",
      detail: `Listed location: ${input.location || "Unspecified"} — verify timezone or relocation requirements.`,
    });
  }

  const ratingOutOf5 = Math.max(1, Math.min(5, Math.round(score * 10) / 10));
  let verdict: PreApplyVerdict = "APPLY";
  let headline = "Worth tailoring and pairing with direct outreach.";

  if (ratingOutOf5 >= 4.2) {
    verdict = "STRONG_APPLY";
    headline = "High-ROI match — prioritize tailoring and hiring-team outreach.";
  } else if (ratingOutOf5 >= 3.3) {
    verdict = "APPLY";
    headline = "Solid match — tailor keywords and reach out to a team lead or recruiter.";
  } else if (ratingOutOf5 >= 2.4) {
    verdict = "STRETCH";
    headline = "Stretch role — only apply if you reach out directly to the hiring team.";
  } else {
    verdict = "SKIP";
    headline = "Low-ROI / high-risk match — focus your energy on better-aligned roles.";
  }

  return {
    verdict,
    ratingOutOf5,
    headline,
    checks,
  };
}
