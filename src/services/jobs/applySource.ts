/**
 * Detects when a job's application URL points to an aggregator/feed board
 * rather than the employer's own posting, so the UI can label the action
 * honestly ("Apply on We Work Remotely") instead of implying a direct post.
 */
const BOARD_HOSTS: Array<[RegExp, string]> = [
  [/(^|\.)weworkremotely\.com$/i, "We Work Remotely"],
  [/(^|\.)remotive\.com$/i, "Remotive"],
  [/(^|\.)jobicy\.com$/i, "Jobicy"],
  [/(^|\.)himalayas\.app$/i, "Himalayas"],
  [/(^|\.)freehire\.me$/i, "Freehire"],
  [/(^|\.)linkedin\.com$/i, "LinkedIn"],
  [/(^|\.)indeed\.com$/i, "Indeed"],
  [/(^|\.)glassdoor\.[a-z.]+$/i, "Glassdoor"],
];

export function getJobBoardSource(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    for (const [pattern, label] of BOARD_HOSTS) {
      if (pattern.test(host)) return label;
    }
  } catch {
    // malformed/relative URL — no board label
  }
  return null;
}

/** "Apply on <Board>" when the link goes through a job board, else the fallback. */
export function applyLinkLabel(url: string, fallback: string): string {
  const board = getJobBoardSource(url);
  return board ? `Apply on ${board}` : fallback;
}
