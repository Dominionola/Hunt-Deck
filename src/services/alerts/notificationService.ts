/**
 * Hunt Deck — Real-Time Notification & Alert Dispatcher
 * 
 * Implements PRD Module 11:
 *  - Dispatches instant in-app alerts and notifications
 *  - Formats branded institutional email alert payloads (Resend compatible)
 *  - Renders "Why You Were Alerted" intelligence hooks
 *  - Tracks alert delivery status and candidate engagement telemetry
 */

import type { MatchedFirstMoverAlert } from "./firstMoverQueue";
import { emitTelemetryEvent } from "@/lib/telemetry";
import { sendTransactionalEmail } from "@/services/email/resendAdapter";

export interface InAppNotification {
  id: string;
  userId: string;
  type: "first_mover_job" | "application_status" | "contact_verified";
  title: string;
  body: string;
  fitScore?: number;
  company: string;
  jobId: string;
  actionUrl: string;
  read: boolean;
  createdAt: string;
}

export interface BrandedEmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  metadata: {
    alertId: string;
    jobId: string;
    fitScore: number;
    company: string;
  };
}

export type EmailDeliveryStatus = "sent" | "failed" | "unconfigured" | "skipped";

export interface NotificationDeliveryResult {
  deliveredInApp: boolean;
  deliveredEmail: boolean;
  emailDeliveryStatus?: EmailDeliveryStatus;
  inAppNotification?: InAppNotification;
  emailPayload?: BrandedEmailPayload;
}

export interface DispatchAlertOptions {
  sendEmail?: boolean;
  requireLiveDelivery?: boolean;
  emailSender?: typeof sendTransactionalEmail;
}

// In-memory feed for active notifications in session
const userNotificationFeeds = new Map<string, InAppNotification[]>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getAppBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/$/, "");
  }
  return "https://hunt-deck.dominionsamuelola.workers.dev";
}

export function isTransactionalEmailConfigured(): boolean {
  const apiKey = (process.env.RESEND_API_KEY ?? "").trim();
  const from = (process.env.EMAIL_FROM ?? "").trim();
  if (!apiKey || apiKey === "re_your_resend_api_key" || apiKey.includes("your_resend_api_key")) {
    return false;
  }
  return Boolean(from && from.includes("@"));
}

/**
 * Builds an In-App Notification from a First-Mover Alert
 */
export function buildInAppAlertNotification(alert: MatchedFirstMoverAlert): InAppNotification {
  return {
    id: `notif_${alert.alertId}`,
    userId: alert.userId,
    type: "first_mover_job",
    title: `First-Mover Alert: ${alert.job.title} (${alert.fitScore}% Match)`,
    body: `${alert.job.company} posted this ${alert.postedMinutesAgo}m ago. ${alert.whyAlerted}`,
    fitScore: alert.fitScore,
    company: alert.job.company,
    jobId: alert.job.jobId,
    actionUrl: `/dashboard/tailor/${encodeURIComponent(alert.job.jobId)}`,
    read: false,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Formats a branded HTML email payload for Resend transactional sending
 * Styled in accordance with design.md (#16213A, #2D5F8A, #FAF7F0)
 */
export function formatBrandedEmailPayload(
  alert: MatchedFirstMoverAlert,
  recipientEmail: string
): BrandedEmailPayload {
  const subject = `First-Mover Alert: ${alert.job.title} at ${alert.job.company} (${alert.fitScore}% Match)`;
  const tailorUrl = `${getAppBaseUrl()}/dashboard/tailor/${encodeURIComponent(alert.job.jobId)}`;

  const topSkillsList = alert.matchingSkills
    .map(
      (s) =>
        `<span style="display:inline-block;background:#E3EDF5;color:#2D5F8A;padding:3px 8px;border-radius:4px;font-size:12px;font-weight:600;margin-right:6px;margin-bottom:4px;">${escapeHtml(s)}</span>`
    )
    .join("");

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#FAF7F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#16213A;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E1D8;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.04);">
    <!-- Header -->
    <div style="background:#16213A;padding:20px 28px;">
      <span style="color:#FAF7F0;font-size:16px;font-weight:700;letter-spacing:-0.01em;">Hunt Deck</span>
      <span style="color:#94B4CA;font-size:12px;margin-left:8px;font-weight:500;">First-Mover Alert</span>
    </div>

    <!-- Body -->
    <div style="padding:28px;">
      <div style="display:flex;align-items:center;margin-bottom:16px;">
        <span style="background:#DCFCE7;color:#15803D;font-size:12px;font-weight:700;padding:4px 10px;border-radius:20px;border:1px solid #BBF7D0;">
          ${alert.fitScore}% Fit Score
        </span>
        <span style="color:#5B6478;font-size:13px;margin-left:12px;">
          Live for ~${alert.postedMinutesAgo} minutes
        </span>
      </div>

      <h1 style="margin:0 0 6px 0;font-size:22px;line-height:1.3;color:#16213A;font-weight:700;">
        ${escapeHtml(alert.job.title)}
      </h1>
      <div style="color:#2D5F8A;font-size:15px;font-weight:600;margin-bottom:16px;">
        ${escapeHtml(alert.job.company)} &bull; ${escapeHtml(alert.job.location)} ${alert.job.salary ? `&bull; ${escapeHtml(alert.job.salary)}` : ""}
      </div>

      <!-- Why You Were Alerted -->
      <div style="background:#FAF7F0;border-left:3px solid #2D5F8A;padding:14px 16px;border-radius:0 8px 8px 0;margin-bottom:20px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#5B6478;letter-spacing:0.05em;margin-bottom:4px;">
          Why You Were Alerted
        </div>
        <p style="margin:0;font-size:14px;line-height:1.5;color:#16213A;">
          ${escapeHtml(alert.whyAlerted)}
        </p>
      </div>

      <!-- Key Matching Skills -->
      <div style="margin-bottom:24px;">
        <div style="font-size:12px;font-weight:600;color:#5B6478;margin-bottom:8px;">
          Key Matching Skills
        </div>
        <div>
          ${topSkillsList || '<span style="color:#5B6478;font-size:13px;">Direct role requirements alignment</span>'}
        </div>
      </div>

      <!-- CTA Button -->
      <div style="margin-top:28px;">
        <a href="${escapeHtml(tailorUrl)}"
           style="display:inline-block;background:#16213A;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;text-align:center;">
          Review & Tailor Application Pack &rarr;
        </a>
      </div>
    </div>

    <!-- Footer -->
    <div style="padding:16px 28px;background:#FAF7F0;border-top:1px solid #E5E1D8;font-size:12px;color:#5B6478;text-align:center;">
      You received this because you have an active First-Mover Alert Profile on Hunt Deck.
    </div>
  </div>
</body>
</html>
  `.trim();

  const text = `
First-Mover Alert: ${alert.job.title} at ${alert.job.company} (${alert.fitScore}% Match)

Posted ~${alert.postedMinutesAgo} minutes ago.
Location: ${alert.job.location}
${alert.job.salary ? `Salary: ${alert.job.salary}` : ""}

Why You Were Alerted:
${alert.whyAlerted}

Matching Skills: ${alert.matchingSkills.join(", ")}

Tailor and submit your application pack here:
${tailorUrl}
  `.trim();

  return {
    to: recipientEmail,
    subject,
    html,
    text,
    metadata: {
      alertId: alert.alertId,
      jobId: alert.job.jobId,
      fitScore: alert.fitScore,
      company: alert.job.company,
    },
  };
}

/**
 * Dispatches an alert to both in-app feed and Resend email channel (when configured).
 */
export async function dispatchFirstMoverAlert(
  alert: MatchedFirstMoverAlert,
  userEmail?: string,
  options: DispatchAlertOptions = {}
): Promise<NotificationDeliveryResult> {
  // 1. In-App notification
  const inApp = buildInAppAlertNotification(alert);
  let userFeed = userNotificationFeeds.get(alert.userId);
  if (!userFeed) {
    userFeed = [];
    userNotificationFeeds.set(alert.userId, userFeed);
  }
  userFeed.unshift(inApp);
  if (userFeed.length > 50) {
    userFeed.length = 50;
  }

  // 2. Email payload & live Resend send when configured
  let emailPayload: BrandedEmailPayload | undefined;
  let emailDeliveryStatus: EmailDeliveryStatus = "skipped";
  let deliveredEmail = false;

  if (userEmail) {
    emailPayload = formatBrandedEmailPayload(alert, userEmail);
    const shouldSend = options.sendEmail !== false;
    const configured = Boolean(options.emailSender) || isTransactionalEmailConfigured();

    if (shouldSend && configured) {
      const sender = options.emailSender ?? sendTransactionalEmail;
      const safeOwnerId = alert.userId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120) || "user";
      const safeKey = `fma:${safeOwnerId}:${alert.job.jobId}`
        .replace(/[^a-zA-Z0-9:_-]/g, "_")
        .slice(0, 128);
      try {
        await sender({
          ownerId: safeOwnerId,
          to: userEmail,
          subject: emailPayload.subject,
          html: emailPayload.html,
          text: emailPayload.text,
          idempotencyKey: safeKey.length >= 8 ? safeKey : `${safeKey}_alert`,
        });
        emailDeliveryStatus = "sent";
        deliveredEmail = true;
      } catch {
        emailDeliveryStatus = "failed";
        deliveredEmail = false;
      }
    } else {
      emailDeliveryStatus = shouldSend ? "unconfigured" : "skipped";
      deliveredEmail = !options.requireLiveDelivery;
    }
  }

  emitTelemetryEvent("first_mover_alert_delivered", alert.userId, {
    alertId: alert.alertId,
    jobId: alert.job.jobId,
    fitScore: alert.fitScore,
    deliveredEmail,
    emailDeliveryStatus,
  });

  return {
    deliveredInApp: true,
    deliveredEmail,
    emailDeliveryStatus,
    inAppNotification: inApp,
    emailPayload,
  };
}

export function getUserInAppNotifications(userId: string): InAppNotification[] {
  return userNotificationFeeds.get(userId) || [];
}

export function clearUserNotifications(userId: string): void {
  userNotificationFeeds.delete(userId);
}
