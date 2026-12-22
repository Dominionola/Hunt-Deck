import { BoardRequestError } from "./publicBoard";

/**
 * Shared helpers for VC portfolio-board adapters (Getro, Consider).
 *
 * These boards live on arbitrary vanity hosts (jobs.accel.com,
 * jobs.sequoiacap.com, …) supplied by an admin, so the host must be vetted
 * before any outbound request. The host is a public HTTPS hostname only —
 * no scheme, path, port, or IP literal — and every fetch uses
 * `redirect: "error"` so a 3xx cannot be followed to an internal target.
 */

const PUBLIC_HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Returns a lower-cased public hostname, or `null` when it is not one. */
export function normalizePublicHostname(host: string): string | null {
  const value = host.trim().toLowerCase();
  if (!PUBLIC_HOST_RE.test(value)) return null;
  if (/^\d+(\.\d+){3}$/.test(value)) return null; // IPv4 literal
  if (
    value === "localhost" ||
    value.endsWith(".local") ||
    value.endsWith(".localdomain") ||
    value.endsWith(".internal")
  ) {
    return null;
  }
  return value;
}

/** Reads a response body as UTF-8 text, bounded, mapping upstream errors to `BoardRequestError`. */
export async function readBoundedText(response: Response, maxBytes = 8 * 1024 * 1024): Promise<string> {
  if (!response.ok) {
    throw new BoardRequestError(response.status === 429 || response.status >= 500, {
      stage: "http_status",
      status: response.status,
    });
  }
  const reader = response.body?.getReader();
  if (!reader) throw new BoardRequestError(false, { stage: "body_empty", status: response.status });
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new BoardRequestError(false, { stage: "body_too_large" });
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } catch (error) {
    throw error instanceof BoardRequestError ? error : new BoardRequestError(true, { stage: "body_read" });
  }
  return body;
}

/**
 * Normalizes a board timestamp to a `Date`. Accepts Unix seconds, Unix
 * milliseconds, and ISO-8601 strings; non-positive or unparseable values
 * return `undefined` rather than dating a posting to the epoch.
 */
export function toDate(value: number | string | null | undefined): Date | undefined {
  if (value == null || value === "") return undefined;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Extracts the single-line JSON object assigned to `window.<name> = {...};`
 * from an inline script, balancing braces so nested objects survive.
 */
export function extractServerData(html: string, name: string): Record<string, unknown> | null {
  const marker = `window.${name}`;
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const brace = html.indexOf("{", start);
  if (brace < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = brace; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(html.slice(brace, i + 1));
          return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
