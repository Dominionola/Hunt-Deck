import type { FeedbackLoopCaseRecord } from "./types";

/**
 * feedback-guess skill rules implemented for the 10-minute background check.
 * The playbook lives in .opencode/skills/feedback-guess/SKILL.md.
 *
 * Three short lines only:
 *   1. What the app observed (step, counts, signal).
 *   2. One plausible guess that could be wrong.
 *   3. The operator's sign-off.
 * No question, survey, sensitive detail, or proposed fix.
 */

export const FEEDBACK_GUESS_SIGN_OFF = "Dominion";
export const FEEDBACK_GUESS_MAX_LINE_LENGTH = 110;

const STEP_LABELS: Record<string, string> = {
  export_download: "Export",
  export_csv: "Export",
  export_rows: "Export",
  apply_job: "application",
  tailor_resume: "resume tailoring",
  tailor_cover_letter: "cover letter tailoring",
  save_job: "saving a job",
};

const GUESSES: Record<string, Record<string, string>> = {
  export_download: {
    failed_result: "you needed Excel instead of a CSV",
    started_no_finish: "the export took too long, so you closed the tab",
    click_burst: "the export button wasn't where you expected it",
    error_burst: "the export kept rejecting the filters you picked",
    cancel_burst: "the file wasn't in the format you needed",
  },
  apply_job: {
    failed_result: "the submit button timed out even though it looked fine",
    started_no_finish: "you got pulled away before you could send the application",
    click_burst: "the next step wasn't where you expected it",
    error_burst: "the form kept rejecting something you entered",
    cancel_burst: "you decided that role wasn't worth applying to",
  },
  tailor_resume: {
    failed_result: "the draft came out shorter than you expected",
    started_no_finish: "you wanted to compare it with your master resume first",
    click_burst: "the tailor button wasn't where you expected it",
    error_burst: "the page kept timing out while tailoring",
    cancel_burst: "you changed your mind about that role",
  },
  tailor_cover_letter: {
    failed_result: "the draft came out shorter than you expected",
    started_no_finish: "you wanted to edit the letter somewhere else",
    click_burst: "the generate button wasn't where you expected it",
    error_burst: "the page kept timing out while writing the letter",
    cancel_burst: "you changed your mind about that role",
  },
  save_job: {
    failed_result: "the job didn't show up in your saved list",
    started_no_finish: "you got pulled away before saving the job",
    click_burst: "the save button wasn't where you expected it",
    error_burst: "the page kept rejecting the job you tried to save",
    cancel_burst: "you decided the role wasn't a fit",
  },
};

const FALLBACK_GUESSES: Record<string, string> = {
  failed_result: "the result didn't match what you expected",
  started_no_finish: "something came up before you could finish",
  click_burst: "the next step wasn't where you expected it",
  error_burst: "the page kept rejecting something you entered",
  cancel_burst: "you decided it wasn't worth continuing",
};

export function stepLabel(step: string): string {
  const known = STEP_LABELS[step];
  if (known) return known;
  const words = step.replace(/[_-]+/g, " ").trim();
  if (!words) return "this step";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function observedLine(
  caseRecord: Pick<FeedbackLoopCaseRecord, "step" | "reason" | "expectedCount" | "actualCount">,
): string {
  const label = stepLabel(caseRecord.step);
  switch (caseRecord.reason) {
    case "failed_result":
      if (caseRecord.expectedCount !== null && caseRecord.actualCount !== null) {
        return `I saw your ${label} stop at ${caseRecord.actualCount} of ${caseRecord.expectedCount}.`;
      }
      return `I saw your ${label} stop before it finished.`;
    case "click_burst":
      return `I saw you click around ${label} a few times and leave.`;
    case "error_burst":
      return `I saw ${label} hit an error a few times and stop.`;
    case "cancel_burst":
      return `I saw you start ${label} a few times and leave.`;
    case "started_no_finish":
    default:
      return `I saw you start ${label} and not finish.`;
  }
}

function guessLine(
  caseRecord: Pick<FeedbackLoopCaseRecord, "step" | "reason">,
): string {
  const guess =
    GUESSES[caseRecord.step]?.[caseRecord.reason] ??
    FALLBACK_GUESSES[caseRecord.reason] ??
    "something small got in the way";
  return `My guess is ${guess}.`;
}

export interface FeedbackGuessDraft {
  subject: string;
  lines: [string, string, string];
  text: string;
  html: string;
}

/**
 * Validate the feedback-guess output contract before a draft can leave the
 * building. Returns a list of rule violations (empty means valid).
 */
export function validateFeedbackGuessDraft(
  draft: Pick<FeedbackGuessDraft, "lines" | "text">,
  context?: { signedInId?: string },
): string[] {
  const errors: string[] = [];
  const lines = draft.lines;
  if (!Array.isArray(lines) || lines.length !== 3) {
    errors.push("message must have exactly three lines");
  }
  const textLines = draft.text.split("\n");
  if (textLines.length !== 3) errors.push("rendered text must have exactly three lines");
  lines.forEach((line, index) => {
    if (typeof line !== "string" || line.trim().length === 0) errors.push(`line ${index + 1} is empty`);
    if (line.length > FEEDBACK_GUESS_MAX_LINE_LENGTH) {
      errors.push(`line ${index + 1} exceeds ${FEEDBACK_GUESS_MAX_LINE_LENGTH} characters`);
    }
  });
  if (lines[2] !== FEEDBACK_GUESS_SIGN_OFF) {
    errors.push("third line must be the operator sign-off");
  }
  const combined = draft.text;
  if (combined.includes("?")) errors.push("no question marks allowed");
  if (/\b(survey|question|questionnaire|rate us|reply|respond|let me know|can you|could you|would you|did you|what do you|why did you|how did you|please)\b/i.test(combined)) {
    errors.push("no survey or question language allowed");
  }
  if (/\b(fix|we'll|we will|you should|try again|update|patch|deploy|workaround)\b/i.test(combined)) {
    errors.push("no proposed fix or follow-up instruction allowed");
  }
  if (/@|https?:\/\/|www\./i.test(combined)) {
    errors.push("no email addresses or links allowed");
  }
  if (/\b(password|token|secret|salary|phone number|home address|ssn|passport|bank)\b/i.test(combined)) {
    errors.push("no sensitive details allowed");
  }
  if (context?.signedInId && combined.includes(context.signedInId)) {
    errors.push("signed-in ID must never appear in a draft");
  }
  return errors;
}

/**
 * Build the three-line feedback guess email from app-observed facts only.
 * This is the draft the background check sends in live mode after approval
 * and every pre-send recheck passes.
 */
export function buildWrongGuessEmail(
  caseRecord: Pick<
    FeedbackLoopCaseRecord,
    "step" | "reason" | "expectedCount" | "actualCount" | "signedInId"
  >,
): FeedbackGuessDraft {
  const lines: [string, string, string] = [
    observedLine(caseRecord),
    guessLine(caseRecord),
    FEEDBACK_GUESS_SIGN_OFF,
  ];
  const text = lines.join("\n");
  const html = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
  const draft: FeedbackGuessDraft = {
    subject: `About your ${stepLabel(caseRecord.step)}`,
    lines,
    text,
    html,
  };
  const errors = validateFeedbackGuessDraft(draft, { signedInId: caseRecord.signedInId });
  if (errors.length > 0) {
    throw new Error(`Feedback guess draft violates rules: ${errors.join("; ")}`);
  }
  return draft;
}
