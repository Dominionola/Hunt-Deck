import { getPersonalizedJobs } from "@/services/jobs/personalizedJobs";
import { persistIngestedJob } from "@/services/jobs/persistJob";
import type { RawIngestedJob } from "@/services/jobs/adapters/types";
import { fetchRemotiveJobs } from "@/services/jobs/adapters/remotiveAdapter";
import { fetchJobicyJobs } from "@/services/jobs/adapters/jobicyAdapter";
import { fetchHimalayasJobs } from "@/services/jobs/adapters/himalayasAdapter";
import { scoreExternalJobFit } from "@/services/jobs/supplementalMatchScorer";
import {
  sendTransactionalEmail,
  type SendTransactionalEmailInput,
} from "@/services/email/resendAdapter";

export const LOW_MATCH_THRESHOLD = 5;
const MIN_COMPATIBLE_SIMILARITY = 45;
const MAX_QUERIES = 2;
const PER_SOURCE_LIMIT = 10;
const MAX_PERSIST_PER_BACKFILL = 8;
const MAX_EMAIL_JOBS = 5;
const FALLBACK_APP_BASE_URL = "https://huntdeck.app";

export interface LowMatchBackfillInput {
  userId: string;
  email: string;
  name?: string | null;
  targetTitles: string[];
  skills?: string[];
  preferredRemote?: string;
  threshold?: number;
}

export interface LowMatchBackfillResult {
  triggered: boolean;
  existingCount: number;
  fetchedCount: number;
  ingestedCount: number;
  emailed: boolean;
  matchedJobsCount: number;
  reason?: string;
}

export interface LowMatchBackfillDeps {
  countCompatibleJobs?: (userId: string, threshold: number) => Promise<number>;
  fetchRemotive?: typeof fetchRemotiveJobs;
  fetchJobicy?: typeof fetchJobicyJobs;
  fetchHimalayas?: typeof fetchHimalayasJobs;
  persistJob?: typeof persistIngestedJob;
  isEmailConfigured?: () => boolean;
  sendEmail?: (input: SendTransactionalEmailInput) => Promise<{ id: string; attempts: number }>;
  now?: () => Date;
  appBaseUrl?: string;
}

interface ScoredCandidate {
  job: RawIngestedJob;
  score: number;
  matchesTargetRole: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function resolveAppBaseUrl(override?: string): string {
  const candidate = (override ?? process.env.NEXT_PUBLIC_APP_URL ?? FALLBACK_APP_BASE_URL).trim();
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to canonical production origin.
  }
  return FALLBACK_APP_BASE_URL;
}

function safeHttpsHref(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    // Ignore invalid URL.
  }
  return fallback;
}

/** Builds a Resend-safe ownerId matching /^[a-zA-Z0-9_-]+$/ (no colons). */
export function buildBackfillOwnerId(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100) || "user";
  return `backfill_${safe}`;
}

function buildBackfillIdempotencyKey(userId: string, date: Date): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "user";
  const day = date.toISOString().slice(0, 10);
  return `onboarding_backfill:${safe}:${day}`;
}

async function defaultCountCompatibleJobs(userId: string, threshold: number): Promise<number> {
  const feed = await getPersonalizedJobs(userId, {
    page: 1,
    limit: threshold,
    sort: "recommended",
    minSimilarity: MIN_COMPATIBLE_SIMILARITY,
    regionScope: "ANY",
    visaOnly: false,
  });
  return feed.items.length;
}

function deduplicateCandidates(candidates: RawIngestedJob[]): RawIngestedJob[] {
  const seenUrls = new Set<string>();
  const seenTitleCompany = new Set<string>();
  const result: RawIngestedJob[] = [];

  for (const job of candidates) {
    const urlKey = job.applicationUrl.trim().toLowerCase();
    const pairKey = `${job.company.trim().toLowerCase()}::${job.title.trim().toLowerCase()}`;
    if (seenUrls.has(urlKey) || seenTitleCompany.has(pairKey)) continue;
    seenUrls.add(urlKey);
    seenTitleCompany.add(pairKey);
    result.push(job);
  }
  return result;
}

function renderBackfillEmail(params: {
  name?: string | null;
  targetTitles: string[];
  jobs: ScoredCandidate[];
  appBaseUrl: string;
}): { subject: string; html: string; text: string } {
  const firstName = params.name?.trim().split(/\s+/)[0] || "there";
  const jobsUrl = `${params.appBaseUrl}/dashboard/jobs`;
  const settingsUrl = `${params.appBaseUrl}/dashboard/settings`;
  const topJobs = params.jobs.slice(0, MAX_EMAIL_JOBS);
  const roleLabel = topJobs.length === 1 ? "role" : "roles";
  const titlesSummary = params.targetTitles.slice(0, 3).join(", ");

  const subject = `Welcome to Hunt Deck — ${topJobs.length} fresh ${roleLabel} matched to your profile`;

  const htmlRows = topJobs
    .map(({ job, score }) => {
      const href = safeHttpsHref(job.applicationUrl, jobsUrl);
      const locationText = job.location?.trim() || "Remote";
      return `
        <tr>
          <td style="padding:14px 16px;border-bottom:1px solid #E5E1D8;">
            <div style="font-size:15px;font-weight:600;color:#16213A;margin-bottom:4px;">
              <a href="${escapeHtml(href)}" style="color:#16213A;text-decoration:none;">${escapeHtml(job.title)}</a>
            </div>
            <div style="font-size:13px;color:#5B6478;margin-bottom:6px;">
              ${escapeHtml(job.company)} &middot; ${escapeHtml(locationText)} &middot; <strong style="color:#2D5F8A;">${score}% match</strong>
            </div>
            <a href="${escapeHtml(href)}" style="font-size:13px;font-weight:600;color:#2D5F8A;text-decoration:none;">View role &rarr;</a>
          </td>
        </tr>`;
    })
    .join("");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#FAF7F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#16213A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E1D8;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 16px 28px;">
          <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#2D5F8A;margin-bottom:8px;">Hunt Deck</div>
          <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;color:#16213A;">Welcome to Hunt Deck, ${escapeHtml(firstName)}</h1>
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#5B6478;">
            Thank you for signing up to Hunt Deck. Because your profile is freshly onboarded, we ran an extra search across our partner job boards for <strong>${escapeHtml(titlesSummary)}</strong> and found ${topJobs.length} fresh ${roleLabel} you might be interested in:
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:0 12px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #E5E1D8;">
            ${htmlRows}
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px 28px 28px;">
          <a href="${escapeHtml(jobsUrl)}" style="display:inline-block;background:#16213A;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;padding:12px 20px;border-radius:10px;">
            Explore all matched jobs
          </a>
          <p style="margin:18px 0 0 0;font-size:12px;line-height:1.5;color:#5B6478;">
            You can update your target roles or email notification preferences anytime in <a href="${escapeHtml(settingsUrl)}" style="color:#2D5F8A;">Settings</a>.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines = topJobs.map(({ job, score }, idx) => {
    const href = safeHttpsHref(job.applicationUrl, jobsUrl);
    return `${idx + 1}. ${job.title} — ${job.company} (${job.location || "Remote"}, ${score}% match)\n   ${href}`;
  });

  const text = [
    `Hi ${firstName},`,
    "",
    `Thank you for signing up to Hunt Deck! We ran an extra search across our partner job boards for ${titlesSummary} and found ${topJobs.length} fresh ${roleLabel} you might be interested in:`,
    "",
    ...textLines,
    "",
    `Explore all matched jobs: ${jobsUrl}`,
    `Manage preferences: ${settingsUrl}`,
  ].join("\n");

  return { subject, html, text };
}

function defaultIsEmailConfigured(): boolean {
  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  const from = (process.env.EMAIL_FROM ?? "").trim();
  return Boolean(
    apiKey &&
      apiKey !== "re_your_resend_api_key" &&
      !apiKey.includes("your_resend_api_key") &&
      from.includes("@")
  );
}

/**
 * Checks if a newly onboarded user has fewer than `threshold` compatible jobs in the database.
 * When below threshold, ingests fresh roles matching their target titles from free public feeds,
 * persists & embeds them, and emails the user a welcome note with their newly matched roles.
 * Never throws so onboarding completion is never blocked.
 */
export async function runLowMatchBackfillForUser(
  input: LowMatchBackfillInput,
  deps: LowMatchBackfillDeps = {}
): Promise<LowMatchBackfillResult> {
  const threshold = Math.max(1, input.threshold ?? LOW_MATCH_THRESHOLD);
  const countCompatibleJobs = deps.countCompatibleJobs ?? defaultCountCompatibleJobs;
  const fetchRemotive = deps.fetchRemotive ?? fetchRemotiveJobs;
  const fetchJobicy = deps.fetchJobicy ?? fetchJobicyJobs;
  const fetchHimalayas = deps.fetchHimalayas ?? fetchHimalayasJobs;
  const persistJob = deps.persistJob ?? persistIngestedJob;
  const isEmailConfigured = deps.isEmailConfigured ?? defaultIsEmailConfigured;
  const sendEmail = deps.sendEmail ?? ((payload) => sendTransactionalEmail(payload));
  const now = deps.now ?? (() => new Date());
  const appBaseUrl = resolveAppBaseUrl(deps.appBaseUrl);

  const cleanTitles = Array.from(
    new Set(input.targetTitles.map((t) => t.trim()).filter((t) => t.length >= 2))
  ).slice(0, MAX_QUERIES);

  if (cleanTitles.length === 0) {
    return {
      triggered: false,
      existingCount: 0,
      fetchedCount: 0,
      ingestedCount: 0,
      emailed: false,
      matchedJobsCount: 0,
      reason: "no_target_titles",
    };
  }

  let existingCount = 0;
  try {
    existingCount = await countCompatibleJobs(input.userId, threshold);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "low_match_backfill_count_failed",
        message: error instanceof Error ? error.message : "unknown",
      })
    );
    existingCount = 0;
  }

  if (existingCount >= threshold) {
    return {
      triggered: false,
      existingCount,
      fetchedCount: 0,
      ingestedCount: 0,
      emailed: false,
      matchedJobsCount: existingCount,
      reason: "threshold_met",
    };
  }

  // Fetch fresh roles in parallel from free public job feeds for the user's top target titles.
  const fetchPromises: Array<Promise<RawIngestedJob[]>> = [];
  for (const query of cleanTitles) {
    fetchPromises.push(
      fetchRemotive({ query, limit: PER_SOURCE_LIMIT }).then((r) => r.items),
      fetchJobicy({ query, limit: PER_SOURCE_LIMIT }).then((r) => r.jobs),
      fetchHimalayas({ query, limit: PER_SOURCE_LIMIT }).then((r) => r.jobs)
    );
  }

  const settled = await Promise.allSettled(fetchPromises);
  const rawCandidates: RawIngestedJob[] = [];
  for (const outcome of settled) {
    if (outcome.status === "fulfilled" && Array.isArray(outcome.value)) {
      rawCandidates.push(...outcome.value);
    }
  }

  const deduped = deduplicateCandidates(rawCandidates);
  const resumeKeywords = (input.skills ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2);
  const preferredRemote = input.preferredRemote ?? "ANY";

  const scored: ScoredCandidate[] = deduped
    .map((job) => {
      const { score, matchesTargetRole } = scoreExternalJobFit(
        {
          title: job.title,
          description: job.description,
          remoteType: job.remoteType ?? "REMOTE_ONLY",
        },
        {
          resumeKeywords,
          targetTitles: cleanTitles,
          preferredRemote,
        }
      );
      return { job, score, matchesTargetRole };
    })
    .filter((item) => item.matchesTargetRole || item.score >= 60)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_PERSIST_PER_BACKFILL);

  let ingestedCount = 0;
  for (const candidate of scored) {
    try {
      const persisted = await persistJob(candidate.job);
      if (persisted.created) {
        ingestedCount += 1;
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "low_match_backfill_persist_failed",
          title: candidate.job.title,
          message: error instanceof Error ? error.message : "unknown",
        })
      );
    }
  }

  let emailed = false;
  if (scored.length > 0 && input.email && isEmailConfigured()) {
    try {
      const { subject, html, text } = renderBackfillEmail({
        name: input.name,
        targetTitles: cleanTitles,
        jobs: scored,
        appBaseUrl,
      });
      await sendEmail({
        ownerId: buildBackfillOwnerId(input.userId),
        to: input.email,
        subject,
        html,
        text,
        idempotencyKey: buildBackfillIdempotencyKey(input.userId, now()),
        headers: {
          "List-Unsubscribe": `<${appBaseUrl}/dashboard/settings>`,
        },
      });
      emailed = true;
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "low_match_backfill_email_failed",
          message: error instanceof Error ? error.message : "unknown",
        })
      );
    }
  }

  return {
    triggered: true,
    existingCount,
    fetchedCount: deduped.length,
    ingestedCount,
    emailed,
    matchedJobsCount: scored.length,
  };
}
