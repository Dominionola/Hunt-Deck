import type { FeedbackEventInput, FeedbackLoopEventKind } from "./types";
import { FEEDBACK_LOOP_EVENT_KINDS } from "./types";
import type { FeedbackLoopStore } from "./store";

export interface FeedbackEventSource {
  fetchEvents(since: Date | null): Promise<FeedbackEventInput[]>;
}

/** Reads the same canonical events straight from the app's own database. */
export function createAppEventSource(store: Pick<FeedbackLoopStore, "listEvents">): FeedbackEventSource {
  return {
    async fetchEvents(since) {
      const rows = await store.listEvents({ since, limit: 20000 });
      return rows.map((row) => ({
        eventId: row.eventId,
        signedInId: row.signedInId,
        step: row.step,
        attemptId: row.attemptId,
        kind: row.kind,
        occurredAt: row.occurredAt,
        receivedAt: row.receivedAt,
        appVersion: row.appVersion,
        success: row.success ?? null,
        expectedCount: row.expectedCount ?? null,
        actualCount: row.actualCount ?? null,
        subjectId: row.subjectId ?? null,
        metadata: row.metadata ?? null,
        source: "app",
      }));
    },
  };
}

export const POSTHOG_EVENT_NAME = "feedback_loop_event";

export interface PostHogEventSourceConfig {
  apiKey: string;
  projectId: string;
  host?: string;
  fetcher?: typeof fetch;
  eventName?: string;
  limit?: number;
}

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as UnknownRecord) : {};
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.toLowerCase() === "true") return true;
    if (value.toLowerCase() === "false") return false;
  }
  return null;
}

function asInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number.parseInt(value.trim(), 10);
  return null;
}

function parseTimestamp(value: unknown): Date | null {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Normalises one PostHog event row (`properties`) into the canonical event
 * shape. The app-generated `feedback_event_id` is the join key shared with the
 * direct app read, so late-arriving analytics rows are ignored as duplicates.
 */
export function normalizePostHogProperties(
  properties: unknown,
  fallback: { distinctId?: string | null; timestamp?: unknown } = {},
): FeedbackEventInput | null {
  const props = asRecord(properties);
  const eventId = asString(props.feedback_event_id ?? props.event_id);
  const signedInId = asString(props.signed_in_id ?? props.signedInId ?? fallback.distinctId);
  const step = asString(props.step);
  const attemptId = asString(props.attempt_id ?? props.attemptId);
  const kindRaw = asString(props.kind)?.toUpperCase() ?? null;
  const kind = kindRaw && (FEEDBACK_LOOP_EVENT_KINDS as readonly string[]).includes(kindRaw)
    ? (kindRaw as FeedbackLoopEventKind)
    : null;
  const occurredAt = parseTimestamp(props.occurred_at ?? fallback.timestamp);
  if (!eventId || !signedInId || !step || !attemptId || !kind || !occurredAt) return null;

  return {
    eventId,
    signedInId,
    step,
    attemptId,
    kind,
    occurredAt,
    appVersion: asString(props.app_version ?? props.appVersion) ?? "unknown",
    success: asBoolean(props.success),
    expectedCount: asInteger(props.expected_count ?? props.expectedCount),
    actualCount: asInteger(props.actual_count ?? props.actualCount),
    subjectId: asString(props.subject_id ?? props.subjectId),
    source: "posthog",
  };
}

function hogqlTimestamp(date: Date): string {
  return date.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
}

export function createPostHogEventSource(config: PostHogEventSourceConfig): FeedbackEventSource {
  const host = (config.host ?? "https://us.posthog.com").replace(/\/+$/, "");
  const eventName = config.eventName ?? POSTHOG_EVENT_NAME;
  const limit = Math.max(1, Math.min(10000, config.limit ?? 5000));
  const fetcher = config.fetcher ?? globalThis.fetch;

  return {
    async fetchEvents(since) {
      const sinceClause = since ? `timestamp >= toDateTime('${hogqlTimestamp(since)}') AND ` : "";
      const query =
        `SELECT uuid, distinct_id, timestamp, properties FROM events ` +
        `WHERE event = '${eventName}' AND ${sinceClause}1 = 1 ` +
        `ORDER BY timestamp ASC LIMIT ${limit}`;
      const response = await fetcher(`${host}/api/projects/${encodeURIComponent(config.projectId)}/query/`, {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`PostHog query failed with status ${response.status}.`);
      }
      const body = (await response.json()) as { results?: unknown[][] } | null;
      const rows = Array.isArray(body?.results) ? body.results : [];
      const events: FeedbackEventInput[] = [];
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const distinctId = asString(row[1]);
        const timestamp = row[2];
        let properties: unknown = row[3];
        if (typeof properties === "string") {
          try {
            properties = JSON.parse(properties);
          } catch {
            properties = {};
          }
        }
        const normalized = normalizePostHogProperties(properties, { distinctId, timestamp });
        if (normalized) events.push(normalized);
      }
      return events;
    },
  };
}

export function createPostHogEventSourceFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetcher?: typeof fetch,
): FeedbackEventSource | null {
  const apiKey = env.POSTHOG_API_KEY?.trim();
  const projectId = env.POSTHOG_PROJECT_ID?.trim();
  if (!apiKey || !projectId) return null;
  return createPostHogEventSource({
    apiKey,
    projectId,
    host: env.POSTHOG_HOST?.trim() || undefined,
    fetcher,
  });
}
