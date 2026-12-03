import { db } from "@/lib/db";
import { getPrimaryResume, getUserResumes } from "@/services/db/resumeService";
import { getUserPipelineApplications } from "@/services/db/applicationService";
import {
  auditAtsFormatting,
  type AtsPreflightAuditReport,
} from "@/services/parsing/formattingValidator";
import { resumeParsedDataSchema, type ResumeParsedData } from "@/lib/validations/resume";
import type { PipelineApplication } from "@/features/applications/types";

export interface MasterResumeHealthSummary {
  id: string;
  title: string;
  updatedAt: string;
  parsedData: ResumeParsedData;
  audit: AtsPreflightAuditReport;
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

export function countQuantifiedBullets(parsedData: ResumeParsedData): {
  quantifiedBullets: number;
  totalBullets: number;
} {
  let totalBullets = 0;
  let quantifiedBullets = 0;
  for (const exp of parsedData.experience ?? []) {
    for (const bullet of exp.bullets ?? []) {
      totalBullets += 1;
      if (/\d+%|\$\d+|\d+\s*(?:x|k|m|ms|s|users|engineers|clients|hrs|hours|days)\b|\b\d{2,}\b/i.test(bullet)) {
        quantifiedBullets += 1;
      }
    }
  }
  return { quantifiedBullets, totalBullets };
}

export async function loadResumeHubData(userId: string): Promise<LoadedResumeHub> {
  let resume = await getPrimaryResume(userId);
  if (!resume) {
    const all = await getUserResumes(userId);
    resume = all[0] ?? null;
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
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(parsed.data);
      masterResume = {
        id: resume.id,
        title: resume.title,
        updatedAt: resume.updatedAt.toISOString(),
        parsedData: parsed.data,
        audit,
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
