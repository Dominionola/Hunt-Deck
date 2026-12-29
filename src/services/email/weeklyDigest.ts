import { db } from "@/lib/db";
import { sendTransactionalEmail } from "@/services/email/resendAdapter";
import { getPersonalizedJobs } from "@/services/jobs/personalizedJobs";
import { ApplicationStatus } from "@prisma/client";

export interface WeeklyDigestJob {
  id: string;
  company: string;
  title: string;
  location: string | null;
  remoteType: string;
  salaryMin: number | null;
  salaryMax: number | null;
  applicationUrl: string;
  postedAt: Date;
  savedAt: Date;
  fitScore?: number | null;
  source?: "matched" | "saved";
}

export interface WeeklyDigestData {
  userId: string;
  userEmail: string;
  userName: string | null;
  jobs: WeeklyDigestJob[];
  weekStart: Date;
  weekEnd: Date;
}

const FALLBACK_APP_BASE_URL = "https://huntdeck.app";

export function buildDigestOwnerId(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 110) || "user";
  return `digest_${safe}`;
}

/**
 * Escape untrusted job and profile values before putting them in email HTML.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseHttpUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Only allow absolute HTTP(S) application links with no embedded credentials.
 */
export function safeApplicationUrl(value: string | null | undefined): string | null {
  return parseHttpUrl(value)?.toString() ?? null;
}

/**
 * Resolve the Hunt Deck base URL from trusted configuration and reject unsafe schemes.
 */
export function getAppBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const parsed = parseHttpUrl(configured);
  if (parsed) {
    parsed.hash = "";
    parsed.search = "";
    return parsed.toString().replace(/\/$/, "");
  }
  return FALLBACK_APP_BASE_URL;
}

/**
 * Find users who should receive a weekly digest this week
 * Based on their profile preferences (day, hour, timezone)
 */
export async function findUsersForWeeklyDigest(): Promise<
  Array<{ userId: string; email: string; name: string | null; profileId: string }>
> {
  const now = new Date();
  const currentDay = now.getUTCDay(); // 0=Sunday, 1=Monday, ...
  const currentHour = now.getUTCHours();

  // Find profiles where:
  // - emailDigestEnabled = true
  // - emailDigestDay matches current UTC day
  // - emailDigestHour matches current UTC hour (within the same hour window)
  // - Haven't already received a digest this week (lastDigestSentAt is before week start)
  const weekStart = new Date(now);
  weekStart.setUTCDate(now.getUTCDate() - now.getUTCDay()); // Sunday of this week
  weekStart.setUTCHours(0, 0, 0, 0);

  const profiles = await db.profile.findMany({
    where: {
      emailDigestEnabled: true,
      emailDigestDay: currentDay,
      emailDigestHour: currentHour,
      OR: [
        { lastDigestSentAt: null },
        { lastDigestSentAt: { lt: weekStart } },
      ],
    },
    include: {
      user: {
        select: { id: true, email: true, name: true },
      },
    },
  });

  return profiles.map((p) => ({
    userId: p.userId,
    email: p.user.email,
    name: p.user.name,
    profileId: p.id,
  }));
}

/**
 * Get saved jobs for a user that haven't been acted upon
 * Filters: status = SAVED, no application activity
 */
export async function getSavedJobsForDigest(
  userId: string,
  weekStart: Date,
  weekEnd: Date
): Promise<WeeklyDigestJob[]> {
  const applications = await db.application.findMany({
    where: {
      userId,
      status: ApplicationStatus.SAVED,
      // Only include jobs saved before the end of this week
      createdAt: { lte: weekEnd },
    },
    include: {
      job: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return applications
    .filter((app) => app.job) // Ensure job exists
    .map((app) => ({
      id: app.job!.id,
      company: app.job!.company,
      title: app.job!.title,
      location: app.job!.location,
      remoteType: app.job!.remoteType,
      salaryMin: app.job!.salaryMin,
      salaryMax: app.job!.salaryMax,
      applicationUrl: app.job!.applicationUrl,
      postedAt: app.job!.postedAt,
      savedAt: app.createdAt,
      fitScore: null,
      source: "saved" as const,
    }));
}

/**
 * Get fresh matched opportunities in the user's field using personalized vector ranking,
 * falling back to target-title keyword matches when no resume embedding is ready yet.
 */
export async function getMatchedJobsForDigest(
  userId: string,
  limit = 8
): Promise<WeeklyDigestJob[]> {
  const existingApps = await db.application.findMany({
    where: { userId },
    select: { jobId: true },
  });
  const seenJobIds = new Set(existingApps.map((a) => a.jobId));

  try {
    const personalized = await getPersonalizedJobs(userId, {
      page: 1,
      limit: limit + 6,
      sort: "recommended",
      minSimilarity: 45,
      regionScope: "ANY",
      visaOnly: false,
    });
    if (personalized.personalization === "ready" && personalized.items.length > 0) {
      return personalized.items
        .filter((item) => !seenJobIds.has(item.id))
        .slice(0, limit)
        .map((item) => ({
          id: item.id,
          company: item.company,
          title: item.title,
          location: item.location,
          remoteType: item.remoteType,
          salaryMin: item.salaryMin,
          salaryMax: item.salaryMax,
          applicationUrl: item.applicationUrl,
          postedAt: new Date(item.postedAt),
          savedAt: new Date(),
          fitScore: Math.round(item.semanticSimilarity),
          source: "matched" as const,
        }));
    }
  } catch {
    // Fall back to target-title search if vector search is momentarily unavailable
  }

  const profile = await db.profile.findUnique({
    where: { userId },
    select: { targetTitles: true },
  });
  const titles = (profile?.targetTitles ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 6);
  if (titles.length === 0) return [];

  const titleMatches = await db.jobPosting.findMany({
    where: {
      OR: titles.map((title) => ({ title: { contains: title, mode: "insensitive" } })),
    },
    orderBy: { postedAt: "desc" },
    take: limit + 6,
  });

  return titleMatches
    .filter((job) => !seenJobIds.has(job.id))
    .slice(0, limit)
    .map((job) => ({
      id: job.id,
      company: job.company,
      title: job.title,
      location: job.location,
      remoteType: job.remoteType,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      applicationUrl: job.applicationUrl,
      postedAt: job.postedAt,
      savedAt: new Date(),
      fitScore: null,
      source: "matched" as const,
    }));
}

/**
 * Format salary range for display
 */
function formatSalary(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null;
  if (min != null && max != null) return `$${(min / 1000).toFixed(0)}k - $${(max / 1000).toFixed(0)}k`;
  if (min != null) return `From $${(min / 1000).toFixed(0)}k`;
  if (max != null) return `Up to $${(max / 1000).toFixed(0)}k`;
  return null;
}

/**
 * Format remote type for display
 */
function formatRemoteType(type: string): string {
  switch (type) {
    case "REMOTE_ONLY":
      return "🌍 Remote";
    case "HYBRID":
      return "🏠 Hybrid";
    case "ONSITE":
      return "🏢 Onsite";
    default:
      return "📍 Flexible";
  }
}

/**
 * Generate the branded HTML email for the weekly digest
 */
export function generateWeeklyDigestHtml(data: WeeklyDigestData): string {
  const { userName, jobs, weekStart, weekEnd } = data;
  const appBaseUrl = getAppBaseUrl();
  const safeAppBaseUrl = escapeHtml(appBaseUrl);

  const weekStartStr = weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const weekEndStr = weekEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const safeWeekStartStr = escapeHtml(weekStartStr);
  const safeWeekEndStr = escapeHtml(weekEndStr);
  const safeUserName = userName ? escapeHtml(userName) : null;

  const jobsHtml = jobs
    .slice(0, 10) // Limit to 10 jobs
    .map((job) => {
      const salary = formatSalary(job.salaryMin, job.salaryMax);
      const remote = escapeHtml(formatRemoteType(job.remoteType));
      const jobUrl = escapeHtml(`${appBaseUrl}/dashboard/applications?jobId=${encodeURIComponent(job.id)}`);
      const applyUrl = safeApplicationUrl(job.applicationUrl);
      const safeApplyUrl = applyUrl ? escapeHtml(applyUrl) : null;
      const safeTitle = escapeHtml(job.title);
      const safeCompany = escapeHtml(job.company);
      const safeLocation = job.location ? escapeHtml(job.location) : null;
      const safeSalary = salary ? escapeHtml(salary) : null;
      const safePostedAt = escapeHtml(job.postedAt.toLocaleDateString());

      return `
      <div style="border:1px solid #E5E1D8;border-radius:10px;padding:20px;margin-bottom:16px;background:#FAF7F0;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
          <h3 style="margin:0;font-size:16px;font-weight:700;color:#16213A;line-height:1.3;">
            ${safeTitle}
          </h3>
          <span style="background:#E3EDF5;color:#2D5F8A;font-size:11px;font-weight:700;padding:3px 8px;border-radius:20px;white-space:nowrap;">
            ${remote}
          </span>
        </div>
        <p style="margin:0 0 4px 0;font-size:14px;font-weight:600;color:#2D5F8A;">
          ${safeCompany}
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:13px;color:#5B6478;margin-bottom:12px;">
          ${safeLocation ? `<span>📍 ${safeLocation}</span>` : ""}
          ${safeSalary ? `<span>💰 ${safeSalary}</span>` : ""}
          <span>📅 Posted ${safePostedAt}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${safeApplyUrl ? `<a href="${safeApplyUrl}"
             style="display:inline-block;background:#16213A;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:8px;text-align:center;"
             target="_blank" rel="noopener noreferrer">
            Apply on Company Site
          </a>` : ""}
          <a href="${jobUrl}"
             style="display:inline-block;background:#FFFFFF;color:#16213A;text-decoration:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:8px;text-align:center;border:1px solid #E5E1D8;"
             target="_blank" rel="noopener noreferrer">
            View in Hunt Deck
          </a>
        </div>
      </div>
    `;
    })
    .join("");

  const moreJobsNote =
    jobs.length > 10
      ? `<p style="text-align:center;color:#5B6478;font-size:13px;margin-top:16px;">And ${jobs.length - 10} more saved opportunities…</p>`
      : "";

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Your Weekly Hunt Deck Digest</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF7F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#16213A;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E1D8;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.04);">
    <!-- Header -->
    <div style="background:#16213A;padding:24px 28px;">
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span style="color:#FAF7F0;font-size:20px;font-weight:700;letter-spacing:-0.01em;">Hunt Deck</span>
        <span style="color:#94B4CA;font-size:12px;font-weight:500;">Weekly Digest</span>
      </div>
      <div style="margin-top:8px;color:#94B4CA;font-size:13px;">
        ${safeWeekStartStr} – ${safeWeekEndStr} ${weekStart.getFullYear() === weekEnd.getFullYear() ? "" : weekEnd.getFullYear()}
      </div>
    </div>

    <!-- Body -->
    <div style="padding:28px;">
      <p style="margin:0 0 8px 0;font-size:16px;line-height:1.5;color:#16213A;">
        Hi${safeUserName ? ` ${safeUserName}` : ""},
      </p>
      <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#3B4A5C;">
        We picked <strong>${jobs.length} opportunit${jobs.length !== 1 ? "ies" : "y"}</strong> matched to your profile and saved roles this week.
        Here's your quick rundown — pick one and send a tailored application.
      </p>

      ${jobsHtml}

      ${moreJobsNote}

      <!-- CTA Section -->
      <div style="margin-top:32px;padding:20px;background:#FAF7F0;border:1px solid #E5E1D8;border-radius:10px;text-align:center;">
        <p style="margin:0 0 12px 0;font-size:14px;color:#3B4A5C;">
          Explore more matched roles and tailor your resume in one click.
        </p>
        <a href="${safeAppBaseUrl}/dashboard/jobs"
           style="display:inline-block;background:#16213A;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 28px;border-radius:8px;text-align:center;">
          Browse Matched Jobs →
        </a>
      </div>

      <!-- Tips -->
      <div style="margin-top:24px;padding:16px;background:#FEF3C7;border:1px solid #FDE68A;border-radius:8px;">
        <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;color:#92400E;text-transform:uppercase;letter-spacing:0.05em;">
          Quick Tips
        </p>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#78350F;line-height:1.8;">
          <li>Apply early — applications submitted within 48 hours of posting get 2× more responses</li>
          <li>Use <strong>Tailor Resume</strong> in Hunt Deck to customize your resume for each role</li>
          <li>Track every stage in your <a href="${safeAppBaseUrl}/dashboard/applications" style="color:#2D5F8A;text-decoration:underline;">Application Pipeline</a></li>
        </ul>
      </div>
    </div>

    <!-- Footer -->
    <div style="padding:20px 28px;background:#FAF7F0;border-top:1px solid #E5E1D8;font-size:12px;color:#5B6478;text-align:center;">
      <p style="margin:0 0 8px 0;">
        You received this because you have <strong>Weekly Digest</strong> enabled in your Hunt Deck notification settings.
      </p>
      <p style="margin:0;">
        <a href="${safeAppBaseUrl}/dashboard/jobs" style="color:#2D5F8A;text-decoration:underline;">Manage digest preferences</a>
      </p>
    </div>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Generate plain text version of the weekly digest
 */
export function generateWeeklyDigestText(data: WeeklyDigestData): string {
  const { userName, jobs, weekStart, weekEnd } = data;
  const appBaseUrl = getAppBaseUrl();

  const weekStartStr = weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const weekEndStr = weekEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  let text = `Hunt Deck — Weekly Digest (${weekStartStr} – ${weekEndStr})\n\n`;
  text += `Hi${userName ? ` ${userName}` : ""},\n\n`;
  text += `Here are ${jobs.length} opportunit${jobs.length !== 1 ? "ies" : "y"} matched to your profile and saved roles this week:\n\n`;

  jobs.slice(0, 10).forEach((job, i) => {
    const salary = formatSalary(job.salaryMin, job.salaryMax);
    const remote = formatRemoteType(job.remoteType);
    const applyUrl = safeApplicationUrl(job.applicationUrl);
    text += `${i + 1}. ${job.title} at ${job.company}\n`;
    text += `   ${remote} • ${job.location || "Remote"} ${salary ? `• ${salary}` : ""}\n`;
    text += `   Posted: ${job.postedAt.toLocaleDateString()}\n`;
    if (applyUrl) {
      text += `   Apply: ${applyUrl}\n`;
    }
    text += `   Track in Hunt Deck: ${appBaseUrl}/dashboard/applications?jobId=${encodeURIComponent(job.id)}\n\n`;
  });

  if (jobs.length > 10) {
    text += `And ${jobs.length - 10} more saved opportunities…\n\n`;
  }

  text += `Browse all matched jobs: ${appBaseUrl}/dashboard/jobs\n\n`;
  text += `---\n`;
  text += `You received this because you have Weekly Digest enabled in your Hunt Deck notification settings.\n`;
  text += `Manage digest preferences: ${appBaseUrl}/dashboard/jobs\n`;

  return text;
}

/**
 * Send weekly digest to a single user
 */
export async function sendWeeklyDigestToUser(
  userId: string,
  email: string,
  name: string | null,
  profileId: string
): Promise<{ sent: boolean; jobCount: number; error?: string }> {
  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setUTCDate(now.getUTCDate() - now.getUTCDay()); // Sunday
  weekStart.setUTCHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);
  weekEnd.setUTCHours(23, 59, 59, 999);

  try {
    const [matchedJobs, savedJobs] = await Promise.all([
      getMatchedJobsForDigest(userId, 8),
      getSavedJobsForDigest(userId, weekStart, weekEnd),
    ]);
    const deduped = new Map<string, WeeklyDigestJob>();
    for (const job of [...matchedJobs, ...savedJobs]) {
      if (!deduped.has(job.id)) deduped.set(job.id, job);
    }
    const jobs = [...deduped.values()].slice(0, 10);

    if (jobs.length === 0) {
      // No matched or saved jobs - still update lastDigestSentAt to avoid retrying
      await db.profile.update({
        where: { id: profileId },
        data: { lastDigestSentAt: now },
      });
      return { sent: true, jobCount: 0 };
    }

    const digestData: WeeklyDigestData = {
      userId,
      userEmail: email,
      userName: name,
      jobs,
      weekStart,
      weekEnd,
    };

    const html = generateWeeklyDigestHtml(digestData);
    const text = generateWeeklyDigestText(digestData);

    const weekStartStr = weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const weekEndStr = weekEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const subject = `Your Hunt Deck Weekly Opportunities — ${jobs.length} matched role${jobs.length !== 1 ? "s" : ""} (${weekStartStr} – ${weekEndStr})`;
    const appBaseUrl = getAppBaseUrl();

    await sendTransactionalEmail({
      ownerId: buildDigestOwnerId(userId),
      to: email,
      subject,
      html,
      text,
      idempotencyKey: `weekly_digest:${userId}:${weekStart.toISOString().split("T")[0]}`.replace(/[^a-zA-Z0-9:_-]/g, "_").slice(0, 128),
      headers: {
        "List-Unsubscribe": `<${appBaseUrl}/dashboard/jobs>`,
      },
    });

    // Update last digest sent timestamp
    await db.profile.update({
      where: { id: profileId },
      data: { lastDigestSentAt: now },
    });

    return { sent: true, jobCount: jobs.length };
  } catch (error) {
    console.error(`Failed to send weekly digest to user ${userId}:`, error);
    return { sent: false, jobCount: 0, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

/**
 * Process weekly digests for all eligible users
 * This is the main entry point for the cron job
 */
export async function processWeeklyDigests(): Promise<{
  processed: number;
  sent: number;
  skipped: number;
  errors: Array<{ userId: string; error: string }>;
}> {
  const users = await findUsersForWeeklyDigest();
  const results = {
    processed: 0,
    sent: 0,
    skipped: 0,
    errors: [] as Array<{ userId: string; error: string }>,
  };

  for (const user of users) {
    results.processed++;
    const result = await sendWeeklyDigestToUser(user.userId, user.email, user.name, user.profileId);

    if (result.sent) {
      if (result.jobCount > 0) {
        results.sent++;
      } else {
        results.skipped++;
      }
    } else {
      results.errors.push({ userId: user.userId, error: result.error || "Unknown error" });
    }
  }

  return results;
}
