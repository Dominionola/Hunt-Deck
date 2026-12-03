import { isSafePublicHttpUrl } from "@/services/jobs/externalJobExtractor";
import {
  supervisedApplyReportSchema,
  type SupervisedApplyReport,
} from "@/lib/validations/supervisedApply";

export interface SupervisedApplyCandidate {
  fullName: string;
  email?: string;
  phone?: string;
  location?: string;
}

export interface SupervisedApplyInput {
  applicationUrl: string;
  company: string;
  role: string;
  candidate: SupervisedApplyCandidate;
}

export type SupervisedApplyResult =
  | { configured: false; error: string }
  | { configured: true; report: SupervisedApplyReport };

/**
 * Builds a strict human-in-the-loop TinyFish goal that pre-fills standard fields
 * and stops before submitting if custom questions, 2FA, or CAPTCHAs appear.
 */
export function buildSupervisedApplyGoal(input: SupervisedApplyInput): string {
  const { company, role, candidate } = input;
  return [
    `Open the job application page for "${role}" at "${company}".`,
    `If there is an "Apply" button to open the form, click it.`,
    `Fill ONLY the standard candidate fields you can confidently map:`,
    `- Full Name: "${candidate.fullName}"`,
    candidate.email ? `- Email: "${candidate.email}"` : "",
    candidate.phone ? `- Phone: "${candidate.phone}"` : "",
    candidate.location ? `- Location: "${candidate.location}"` : "",
    `STRICT RULES:`,
    `1. Do NOT solve or bypass any CAPTCHA or anti-bot gate.`,
    `2. Do NOT guess legal, visa/sponsorship, salary, or open-ended screening questions—list them in unansweredQuestions.`,
    `3. Do NOT click final Submit if any required field is unanswered or if email verification/2FA/login is required.`,
    `Return ONLY a JSON object with keys:`,
    `status ("READY_FOR_REVIEW" | "NEEDS_INPUT" | "FAILED"),`,
    `fieldsFilled (string[]),`,
    `unansweredQuestions (string[]),`,
    `verificationRequired (boolean),`,
    `summary (string).`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Runs TinyFish supervised form pre-fill and returns a structured Apply Report. */
export async function runSupervisedApply(
  input: SupervisedApplyInput
): Promise<SupervisedApplyResult> {
  const apiKey = process.env.TINYFISH_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      error:
        "TINYFISH_API_KEY is not configured. Add it to .env.local to enable automated form pre-fill.",
    };
  }

  if (!isSafePublicHttpUrl(input.applicationUrl)) {
    return {
      configured: true,
      report: {
        status: "FAILED",
        fieldsFilled: [],
        unansweredQuestions: [],
        verificationRequired: false,
        summary: "Blocked non-public or invalid application URL.",
        portalUrl: input.applicationUrl,
        ranAt: new Date().toISOString(),
      },
    };
  }

  const goal = buildSupervisedApplyGoal(input);

  try {
    const { TinyFish, EventType, RunStatus } = await import("@tiny-fish/sdk");
    const client = new TinyFish({ apiKey });
    const stream = await client.agent.stream({
      url: input.applicationUrl,
      goal,
    });

    let rawResult: unknown = null;
    for await (const event of stream) {
      if (event.type === EventType.COMPLETE) {
        if (event.status === RunStatus.COMPLETED) {
          rawResult = (event as { result?: unknown; resultJson?: unknown }).result ??
            (event as { resultJson?: unknown }).resultJson;
        }
        break;
      }
    }

    const record =
      rawResult && typeof rawResult === "object"
        ? (rawResult as Record<string, unknown>)
        : {};

    const parsed = supervisedApplyReportSchema.safeParse({
      status: record.status ?? "READY_FOR_REVIEW",
      fieldsFilled: Array.isArray(record.fieldsFilled) ? record.fieldsFilled : [],
      unansweredQuestions: Array.isArray(record.unansweredQuestions)
        ? record.unansweredQuestions
        : [],
      verificationRequired: Boolean(record.verificationRequired),
      summary:
        typeof record.summary === "string" && record.summary.trim().length > 0
          ? record.summary.trim()
          : "Pre-fill completed. Review the application portal before submitting.",
      portalUrl: input.applicationUrl,
      ranAt: new Date().toISOString(),
    });

    return {
      configured: true,
      report: parsed.success
        ? parsed.data
        : {
            status: "READY_FOR_REVIEW",
            fieldsFilled: [],
            unansweredQuestions: [],
            verificationRequired: false,
            summary: "Pre-fill completed. Review the application portal before submitting.",
            portalUrl: input.applicationUrl,
            ranAt: new Date().toISOString(),
          },
    };
  } catch (error) {
    return {
      configured: true,
      report: {
        status: "FAILED",
        fieldsFilled: [],
        unansweredQuestions: [],
        verificationRequired: false,
        summary:
          error instanceof Error
            ? `TinyFish agent could not complete pre-fill: ${error.message}`
            : "TinyFish agent could not complete pre-fill.",
        portalUrl: input.applicationUrl,
        ranAt: new Date().toISOString(),
      },
    };
  }
}
