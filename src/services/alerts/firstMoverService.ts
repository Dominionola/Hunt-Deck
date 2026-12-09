import { db } from "@/lib/db";
import { resumeParsedDataSchema } from "@/lib/validations/resume";
import { resolveDisplayCompanyName } from "@/services/contacts/contactIntelligenceService";
import { extractTechStack } from "@/services/jobs/techStackExtractor";
import {
  evaluateFirstMoverCandidate,
  evaluateJobFit,
  type AlertProfile,
  type IncomingScrapedJob,
  type MatchedFirstMoverAlert,
} from "./firstMoverQueue";
import {
  dispatchFirstMoverAlert,
  getUserInAppNotifications,
  isTransactionalEmailConfigured,
  type InAppNotification,
} from "./notificationService";

function mapAtsSource(atsPlatform: string): IncomingScrapedJob["source"] {
  switch (atsPlatform) {
    case "GREENHOUSE":
      return "greenhouse";
    case "LEVER":
      return "lever";
    case "ASHBY":
      return "ashby";
    case "WORKDAY":
      return "workday";
    default:
      return "direct";
  }
}

function formatSalaryBand(min: number | null, max: number | null): string | undefined {
  if (min && max && max >= min) return `$${min.toLocaleString()} - $${max.toLocaleString()}`;
  if (min) return `$${min.toLocaleString()}+`;
  return undefined;
}

export interface EvaluateUserAlertsResult {
  alerts: MatchedFirstMoverAlert[];
  inAppNotifications: InAppNotification[];
  emailsSent: number;
  emailConfigured: boolean;
}

/**
 * Evaluates recent database job postings against the authenticated user's
 * Profile target titles, remote preference, primary Resume skills, and 30-day
 * company cooldowns.
 */
export async function evaluateUserFirstMoverAlerts(
  userId: string,
  options: {
    dispatch?: boolean;
    sendEmail?: boolean;
    limit?: number;
    lookbackHours?: number;
  } = {}
): Promise<EvaluateUserAlertsResult> {
  const limit = Math.max(1, Math.min(20, options.limit ?? 8));
  const lookbackHours = Math.max(1, Math.min(168, options.lookbackHours ?? 72));
  const since = new Date(Date.now() - lookbackHours * 3600 * 1000);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000);

  const [user, profile, primaryResume, recentApplications, recentJobs] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    }),
    db.profile.findUnique({
      where: { userId },
      select: { id: true, targetTitles: true, remotePreference: true },
    }),
    db.resume.findFirst({
      where: { userId, isPrimary: true },
      select: { parsedData: true },
    }),
    db.application.findMany({
      where: {
        userId,
        status: "APPLIED",
        appliedAt: { gte: thirtyDaysAgo },
      },
      select: { job: { select: { company: true } } },
    }),
    db.jobPosting.findMany({
      where: { postedAt: { gte: since } },
      orderBy: { postedAt: "desc" },
      take: 40,
      select: {
        id: true,
        title: true,
        company: true,
        description: true,
        location: true,
        remoteType: true,
        atsPlatform: true,
        applicationUrl: true,
        postedAt: true,
        salaryMin: true,
        salaryMax: true,
      },
    }),
  ]);

  const emailConfigured = isTransactionalEmailConfigured();
  const targetTitles = profile?.targetTitles ?? [];

  if (!user || targetTitles.length === 0 || recentJobs.length === 0) {
    return {
      alerts: [],
      inAppNotifications: getUserInAppNotifications(userId).slice(0, limit),
      emailsSent: 0,
      emailConfigured,
    };
  }

  const parsedResume = primaryResume?.parsedData
    ? resumeParsedDataSchema.safeParse(primaryResume.parsedData)
    : null;
  const candidateSkills = parsedResume?.success ? parsedResume.data.skills ?? [] : [];

  const alertProfile: AlertProfile = {
    id: profile?.id ?? userId,
    userId,
    targetTitles,
    minFitScore: 70,
    remoteOnly: profile?.remotePreference === "REMOTE_ONLY",
    appliedCompaniesLast30Days: recentApplications.map((a) => a.job.company),
    frequency: "instant",
  };

  const scrapedJobs: IncomingScrapedJob[] = recentJobs.map((job) => {
    const company = resolveDisplayCompanyName(job.company, job.description);
    return {
      jobId: job.id,
      title: job.title,
      company,
      location: job.location || (job.remoteType === "REMOTE_ONLY" ? "Remote" : "Location flexible"),
      isRemote: job.remoteType === "REMOTE_ONLY",
      source: mapAtsSource(job.atsPlatform),
      applyUrl: job.applicationUrl,
      postedAt: job.postedAt.toISOString(),
      salary: formatSalaryBand(job.salaryMin, job.salaryMax),
      requiredSkills: extractTechStack(job.title, job.description),
      descriptionSnippet: job.description.slice(0, 240),
    };
  });

  if (!options.dispatch) {
    const appliedSet = new Set(
      (alertProfile.appliedCompaniesLast30Days ?? []).map((c) => c.toLowerCase())
    );
    const previewAlerts: MatchedFirstMoverAlert[] = [];
    for (const job of scrapedJobs) {
      if (appliedSet.has(job.company.toLowerCase())) continue;
      if (alertProfile.remoteOnly && !job.isRemote) continue;
      const { fitScore, matchingSkills, passesTitle } = evaluateJobFit(
        alertProfile,
        candidateSkills,
        job
      );
      if (!passesTitle || fitScore < alertProfile.minFitScore) continue;
      const minutesAgo = Math.max(
        1,
        Math.round((Date.now() - new Date(job.postedAt).getTime()) / 60000)
      );
      previewAlerts.push({
        alertId: `fma_preview_${job.jobId}`,
        userId,
        job,
        fitScore,
        matchingSkills,
        postedMinutesAgo: minutesAgo,
        whyAlerted: `Matches ${fitScore}% of your profile for ${job.title} at ${job.company}.`,
        createdAt: new Date().toISOString(),
      });
      if (previewAlerts.length >= limit) break;
    }

    return {
      alerts: previewAlerts,
      inAppNotifications: getUserInAppNotifications(userId).slice(0, limit),
      emailsSent: 0,
      emailConfigured,
    };
  }

  const matched: MatchedFirstMoverAlert[] = [];
  let emailsSent = 0;

  for (const job of scrapedJobs) {
    const alert = await evaluateFirstMoverCandidate(alertProfile, candidateSkills, job);
    if (!alert) continue;
    matched.push(alert);
    const delivery = await dispatchFirstMoverAlert(
      alert,
      options.sendEmail ? user.email : undefined,
      { sendEmail: options.sendEmail, requireLiveDelivery: true }
    );
    if (delivery.deliveredEmail) emailsSent += 1;
    if (matched.length >= limit) break;
  }

  return {
    alerts: matched,
    inAppNotifications: getUserInAppNotifications(userId).slice(0, limit),
    emailsSent,
    emailConfigured,
  };
}
