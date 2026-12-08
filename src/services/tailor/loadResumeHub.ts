import { db } from "@/lib/db";
import type { Resume } from "@prisma/client";
import { getPrimaryResume, getUserResumes } from "@/services/db/resumeService";
import { getUserPipelineApplications } from "@/services/db/applicationService";
import {
  auditAtsFormatting,
  type AtsPreflightAuditReport,
} from "@/services/parsing/formattingValidator";
import {
  countQuantifiedBullets,
  evaluateResumeHireability,
  type HireabilityReport,
} from "@/services/parsing/hireabilityScorer";
import { resumeParsedDataSchema, type ResumeParsedData } from "@/lib/validations/resume";
import type { PipelineApplication } from "@/features/applications/types";

export interface MasterResumeHealthSummary {
  id: string;
  title: string;
  updatedAt: string;
  parsedData: ResumeParsedData;
  audit: AtsPreflightAuditReport;
  hireability: HireabilityReport;
  quantifiedBullets: number;
  totalBullets: number;
}

export interface QuickPickJob {
  id: string;
  title: string;
  company: string;
  location: string | null;
  atsPlatform: string;
}

export interface LoadedResumeHub {
  masterResume: MasterResumeHealthSummary | null;
  tailoredApplications: PipelineApplication[];
  suggestedJobs: QuickPickJob[];
}

export { countQuantifiedBullets } from "@/services/parsing/hireabilityScorer";

export async function loadResumeHubData(
  userId: string,
  preloadedPrimaryResume?: Resume | null
): Promise<LoadedResumeHub> {
  let resume = preloadedPrimaryResume ?? null;
  if (!resume) {
    resume = await getPrimaryResume(userId);
    if (!resume) {
      const all = await getUserResumes(userId);
      resume = all[0] ?? null;
    }
  }

  let masterResume: MasterResumeHealthSummary | null = null;
  if (resume) {
    const parsed = resumeParsedDataSchema.safeParse(resume.parsedData);
    if (parsed.success) {
      const audit = auditAtsFormatting(
        resume.extractedText || parsed.data.summary || "",
        parsed.data,
        parsed.data.skills ?? []
      );
      const hireability = evaluateResumeHireability(parsed.data);
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(parsed.data);
      masterResume = {
        id: resume.id,
        title: resume.title,
        updatedAt: resume.updatedAt.toISOString(),
        parsedData: parsed.data,
        audit,
        hireability,
        quantifiedBullets,
        totalBullets,
      };
    }
  }

  const [applications, jobs] = await Promise.all([
    getUserPipelineApplications(userId),
    db.jobPosting.findMany({
      take: 8,
      orderBy: { postedAt: "desc" },
      select: {
        id: true,
        title: true,
        company: true,
        location: true,
        atsPlatform: true,
      },
    }),
  ]);

  const tailoredApplications = applications.filter(
    (app) => app.stage !== "saved" || Boolean(app.coverLetterText)
  );

  return {
    masterResume,
    tailoredApplications,
    suggestedJobs: jobs,
  };
}
