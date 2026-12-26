"use client";

import { useCallback, useEffect, useState } from "react";
import {
  RiCalendarCheckLine,
  RiExternalLinkLine,
  RiGlobalLine,
  RiRefreshLine,
  RiTimeLine,
} from "@remixicon/react";
import { z } from "zod";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Chip } from "@/components/base/badges/chip";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { ingestionCountsSchema } from "@/lib/validations/jobIngestion";

const panel = "rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6";

interface CuratedCareerSource {
  id: string;
  companyName: string;
  url: string;
  region: string;
  focus: string;
  defaultLocation: string;
}

interface CareerScheduleItem {
  id: string;
  url: string;
  enabled: boolean;
  nextRunAt: string;
  intervalHours: number;
}

interface ScrapedPreviewItem {
  title: string;
  company: string;
  location: string | null;
  remoteType: string;
  applicationUrl: string;
  status?: "new" | "existing" | "failed";
}

type ScrapedSites = Record<string, { roles: number; lastScrapedAt: string }>;

function siteHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function formatScrapedDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const syncResultSchema = z.object({
  mode: z.literal("sync"),
  sourceUrl: z.string(),
  companyName: z.string(),
  strategy: z.string(),
  fetched: z.number().int().nonnegative(),
  selected: z.number().int().nonnegative(),
  saved: z.number().int().nonnegative(),
  created: z.number().int().nonnegative().optional(),
  updated: z.number().int().nonnegative().optional(),
  embedded: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  preview: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      location: z.string().nullable(),
      remoteType: z.string(),
      applicationUrl: z.string(),
      status: z.enum(["new", "existing", "failed"]).optional(),
    })
  ),
});

const queueStatusSchema = z.object({
  status: z.string(),
  progress: z.number(),
  result: ingestionCountsSchema.optional(),
});

export function CareerPageScraper() {
  const [url, setUrl] = useState("https://walkreach.com.ng/careers.html");
  const [companyName, setCompanyName] = useState("Walk Reach Solutions");
  const [defaultLocation, setDefaultLocation] = useState("Abuja, Nigeria (Remote)");
  const [discoveryLocation, setDiscoveryLocation] = useState("Lagos, Nigeria");
  const [mode, setMode] = useState<"sync" | "queue">("sync");
  const [curated, setCurated] = useState<CuratedCareerSource[]>([]);
  const [schedules, setSchedules] = useState<CareerScheduleItem[]>([]);
  const [schedulingEnabled, setSchedulingEnabled] = useState(false);
  const [scrapedSites, setScrapedSites] = useState<ScrapedSites>({});
  const [loadingConfig, setLoadingConfig] = useState(true);

  const [state, setState] = useState<{
    busy: boolean;
    jobId?: string;
    message: string;
    error?: string;
    preview: ScrapedPreviewItem[];
  }>({ busy: false, message: "", preview: [] });

  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs/ingestion/career-pages", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as {
        curated?: CuratedCareerSource[];
        schedules?: CareerScheduleItem[];
        schedulingEnabled?: boolean;
        scrapedSites?: ScrapedSites;
      };
      setCurated(data.curated ?? []);
      setSchedules(data.schedules ?? []);
      setSchedulingEnabled(Boolean(data.schedulingEnabled));
      setScrapedSites(data.scrapedSites ?? {});
    } catch {
      // Keep manual form usable even if initial fetch fails
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/jobs/ingestion/career-pages", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then(
        (data: {
          curated?: CuratedCareerSource[];
          schedules?: CareerScheduleItem[];
          schedulingEnabled?: boolean;
          scrapedSites?: ScrapedSites;
        }) => {
          if (!active) return;
          setCurated(data.curated ?? []);
          setSchedules(data.schedules ?? []);
          setSchedulingEnabled(Boolean(data.schedulingEnabled));
      setScrapedSites(data.scrapedSites ?? {});
        }
      )
      .catch(() => {
        // Keep manual form usable even if initial fetch fails
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!state.jobId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let polls = 0;

    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/ingestion/status?jobId=${state.jobId}`, {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (!res.ok) throw new Error();
        const parsed = queueStatusSchema.parse(await res.json());
        if (controller.signal.aborted) return;

        if (parsed.status === "completed" && parsed.result) {
          const c = parsed.result;
          setState((prev) => ({
            ...prev,
            busy: false,
            jobId: undefined,
            message: `Worker finished scraping: ${c.fetched} found, ${c.saved} saved to DB (${c.embedded} newly embedded), ${c.failed} failed.`,
          }));
          return;
        }
        if (parsed.status === "failed") {
          setState((prev) => ({
            ...prev,
            busy: false,
            jobId: undefined,
            error: "Queued career-page scrape failed. Check URL accessibility or try Instant Sync.",
          }));
          return;
        }
        if (++polls >= 120) {
          setState((prev) => ({
            ...prev,
            busy: false,
            jobId: undefined,
            message: "Queued scrape is still pending on worker:jobs.",
          }));
          return;
        }
        setState((prev) => ({
          ...prev,
          message: `Scraping career page in background (${parsed.progress}%)…`,
        }));
        timer = setTimeout(poll, 2500);
      } catch {
        if (!controller.signal.aborted) {
          setState((prev) => ({
            ...prev,
            busy: false,
            jobId: undefined,
            error: "Could not read queued job status.",
          }));
        }
      }
    };

    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [state.jobId]);

  const runScrape = async (target?: {
    url: string;
    companyName?: string;
    defaultLocation?: string;
  }) => {
    const targetUrl = (target?.url ?? url).trim();
    const targetCompany = (target ? target.companyName : companyName)?.trim();
    const targetLocation = (target ? target.defaultLocation : defaultLocation)?.trim();

    if (!targetUrl.startsWith("https://")) {
      setState({
        busy: false,
        message: "",
        error: "Enter a public HTTPS career page URL (e.g. https://walkreach.com.ng/careers.html).",
        preview: [],
      });
      return;
    }

    setState({
      busy: true,
      message: `Scanning ${targetUrl} for open roles…`,
      error: undefined,
      preview: [],
    });

    try {
      const response = await fetch("/api/jobs/ingestion/career-pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          ...(targetCompany ? { companyName: targetCompany } : {}),
          ...(targetLocation ? { defaultLocation: targetLocation } : {}),
          maxJobs: 30,
          followDetailPages: true,
          mode,
        }),
        signal: AbortSignal.timeout(45000),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        jobId?: string;
      };

      if (!response.ok) {
        setState({
          busy: false,
          message: "",
          error: payload.error || "Could not scrape that career page.",
          preview: [],
        });
        return;
      }

      if (mode === "queue" && payload.jobId) {
        setState({
          busy: true,
          jobId: payload.jobId,
          message: "Queued career-page scrape on worker:jobs…",
          preview: [],
        });
        return;
      }

      const synced = syncResultSchema.parse(payload);
      void loadConfig();
      setState({
        busy: false,
        message:
          synced.saved > 0
            ? `${synced.companyName} (${synced.strategy}): ${synced.fetched} roles found — ${synced.created ?? 0} new saved to database, ${synced.updated ?? synced.saved} already in database (refreshed), ${synced.embedded} newly embedded, ${synced.failed} failed. New and refreshed roles are live in Job discovery.`
            : `${synced.companyName}: scanned page (${synced.strategy}), found 0 active openings right now.`,
        preview: synced.preview,
      });
    } catch {
      setState({
        busy: false,
        message: "",
        error: "Request timed out or site blocked automated extraction.",
        preview: [],
      });
    }
  };

  const scheduleCareerUrl = async (targetUrl: string, intervalHours = 24) => {
    setState((prev) => ({ ...prev, busy: true, error: undefined, message: "Saving automatic schedule…" }));
    try {
      const res = await fetch("/api/jobs/ingestion/career-pages", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          intervalHours,
          termsReviewed: true,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setState((prev) => ({
          ...prev,
          busy: false,
          error: payload.error || "Could not schedule career page.",
        }));
        return;
      }
      await loadConfig();
      setState((prev) => ({
        ...prev,
        busy: false,
        message: `Scheduled automatic ${intervalHours}h scraping for ${targetUrl}.`,
      }));
    } catch {
      setState((prev) => ({
        ...prev,
        busy: false,
        error: "Could not save schedule. Try again.",
      }));
    }
  };

  const disableScheduledUrl = async (scheduleId: string) => {
    setState((prev) => ({ ...prev, busy: true, error: undefined }));
    try {
      const res = await fetch("/api/jobs/ingestion/career-pages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error();
      await loadConfig();
      setState((prev) => ({
        ...prev,
        busy: false,
        message: "Disabled scheduled career-page scraper.",
      }));
    } catch {
      setState((prev) => ({
        ...prev,
        busy: false,
        error: "Could not disable schedule.",
      }));
    }
  };

  const runDueNow = async () => {
    setState((prev) => ({
      ...prev,
      busy: true,
      error: undefined,
      message: "Running scheduled career-page scrapers…",
    }));
    try {
      const res = await fetch("/api/jobs/ingestion/career-pages/cron?force=1", {
        method: "POST",
        signal: AbortSignal.timeout(60000),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        processed?: number;
        saved?: number;
        failedSources?: number;
        error?: string;
      };
      if (!res.ok) {
        setState((prev) => ({
          ...prev,
          busy: false,
          error: payload.error || "Scheduled run failed.",
        }));
        return;
      }
      await loadConfig();
      setState((prev) => ({
        ...prev,
        busy: false,
        message: `Automated pass complete: ${payload.processed ?? 0} career pages refreshed, ${payload.saved ?? 0} roles saved.`,
      }));
    } catch {
      setState((prev) => ({
        ...prev,
        busy: false,
        error: "Scheduled run timed out.",
      }));
    }
  };

  const discoverNewCompanies = async () => {
    const loc = discoveryLocation.trim() || "Nigeria";
    setState({
      busy: true,
      message: `Discovering brand-new hiring companies around "${loc}"…`,
      error: undefined,
      preview: [],
    });
    try {
      const res = await fetch("/api/jobs/ingestion/career-pages/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location: loc, maxSites: 4, autoSchedule: true }),
        signal: AbortSignal.timeout(60000),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        candidatesFound?: number;
        probed?: number;
        saved?: number;
        embedded?: number;
        sites?: Array<{ companyName: string; url: string; saved: number }>;
        error?: string;
      };
      if (!res.ok) {
        setState({
          busy: false,
          message: "",
          error: payload.error || "Could not run company auto-discovery.",
          preview: [],
        });
        return;
      }
      await loadConfig();
      const summarySites = (payload.sites ?? [])
        .filter((s) => s.saved > 0)
        .map((s) => `${s.companyName} (${s.saved})`)
        .join(", ");
      setState({
        busy: false,
        message: `Discovery scanned ${payload.probed ?? 0} new portals (${payload.candidatesFound ?? 0} candidates), saved ${payload.saved ?? 0} new roles${summarySites ? `: ${summarySites}` : "."}`,
        preview: [],
      });
    } catch {
      setState({
        busy: false,
        message: "",
        error: "Company auto-discovery timed out. Try a more specific city.",
        preview: [],
      });
    }
  };

  const scrapedCurated = curated.filter((item) => scrapedSites[siteHost(item.url)]);
  const freshCurated = curated.filter((item) => !scrapedSites[siteHost(item.url)]);

  return (
    <section className={panel} aria-labelledby="career-pages-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="career-pages-heading" className="text-headline-medium">
            Automatic Company &amp; University Career Pages
          </h2>
          <p className="mt-2 text-body-2-regular text-text-secondary">
            Scrape roles directly from official employer career portals (including Nigerian companies and universities) using JSON-LD, embedded datasets, sub-page crawling, and AI fallback — no job-board middleman required.
          </p>
        </div>
        <Button
          variant="secondary"
          className="min-h-11"
          leadingIcon={RiRefreshLine}
          disabled={state.busy || schedules.filter((s) => s.enabled).length === 0}
          onClick={() => void runDueNow()}
        >
          Run all scheduled now
        </Button>
      </div>

      {/* Auto-discover brand-new companies not yet in the database */}
      <form
        className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void discoverNewCompanies();
        }}
      >
        <div className="min-w-0 flex-1">
          <Input
            label="Auto-discover brand-new companies by city or region"
            placeholder="e.g. Lagos, Nigeria or London, UK"
            value={discoveryLocation}
            onChange={setDiscoveryLocation}
            isDisabled={state.busy}
            fieldClassName="min-h-11"
          />
        </div>
        <Button type="submit" variant="primary" className="min-h-11" disabled={state.busy}>
          {state.busy ? "Discovering…" : "Discover & scrape new companies"}
        </Button>
      </form>

      {/* Curated verified Nigerian & remote career pages */}
      <div className="mt-4">
        <p className="text-caption-1-semibold text-text-secondary">Verified employer career portals</p>
        {loadingConfig ? (
          <div className="mt-2 h-20 animate-pulse rounded-2xl bg-background-secondary-default" />
        ) : (
          <ul className="mt-2 grid gap-2.5 sm:grid-cols-2">
            {freshCurated.length === 0 && (
              <li className="rounded-2xl border border-separator-border bg-background-secondary-default p-4 text-caption-1-regular text-text-secondary sm:col-span-2">
                All verified portals have been scraped — see “Already scraped” below.
              </li>
            )}
            {freshCurated.map((item) => {
              const isScheduled = schedules.some((s) => s.enabled && s.url === item.url);
              return (
                <li
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-body-medium text-text-primary">{item.companyName}</span>
                      <Chip variant="caption" color="soft">
                        {item.region}
                      </Chip>
                    </div>
                    <p className="mt-1 text-caption-1-regular text-text-secondary">{item.focus}</p>
                    <p className="mt-1 truncate text-caption-1-regular text-text-tertiary">{item.url}</p>
                    {(() => {
                      const scraped = scrapedSites[siteHost(item.url)];
                      return (
                        <p className="mt-1 text-caption-1-semibold text-text-secondary">
                          {scraped
                            ? `Scraped · ${scraped.roles} role${scraped.roles === 1 ? "" : "s"} in database · last ${formatScrapedDate(scraped.lastScrapedAt)}`
                            : "Not scraped yet"}
                        </p>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      className="min-h-11"
                      disabled={state.busy}
                      leadingIcon={RiGlobalLine}
                      onClick={() => {
                        setUrl(item.url);
                        setCompanyName(item.companyName);
                        setDefaultLocation(item.defaultLocation);
                        void runScrape(item);
                      }}
                    >
                      Scrape now
                    </Button>
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={state.busy || !schedulingEnabled || isScheduled}
                      leadingIcon={RiCalendarCheckLine}
                      onClick={() => void scheduleCareerUrl(item.url, 24)}
                    >
                      {isScheduled ? "Scheduled daily" : "Auto-scrape daily"}
                    </Button>
                    <ButtonLink
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="secondary"
                      className="min-h-11"
                      trailingIcon={RiExternalLinkLine}
                    >
                      Open
                      <span className="sr-only"> (opens in a new tab)</span>
                    </ButtonLink>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Already-scraped portals, collapsed so the list stays uncluttered.
          Re-scrape any time; scheduling (below) re-checks automatically. */}
      {scrapedCurated.length > 0 && (
        <div className="mt-4">
          <p className="text-caption-1-semibold text-text-secondary">
            Already scraped ({scrapedCurated.length})
          </p>
          <ul className="mt-2 grid gap-2.5">
            {scrapedCurated.map((item) => {
              const scraped = scrapedSites[siteHost(item.url)];
              const isScheduled = schedules.some((s) => s.enabled && s.url === item.url);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-body-2-medium text-text-primary">{item.companyName}</p>
                    <p className="text-caption-1-regular text-text-secondary">
                      {scraped
                        ? `${scraped.roles} role${scraped.roles === 1 ? "" : "s"} in database · last scraped ${formatScrapedDate(scraped.lastScrapedAt)}${isScheduled ? " · auto-checking scheduled" : ""}`
                        : item.url}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={state.busy}
                      leadingIcon={RiRefreshLine}
                      onClick={() => {
                        setUrl(item.url);
                        setCompanyName(item.companyName);
                        setDefaultLocation(item.defaultLocation);
                        void runScrape(item);
                      }}
                    >
                      Re-scrape
                    </Button>
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={state.busy || !schedulingEnabled || isScheduled}
                      leadingIcon={RiCalendarCheckLine}
                      onClick={() => void scheduleCareerUrl(item.url, 24)}
                    >
                      {isScheduled ? "Scheduled daily" : "Auto-check daily"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Custom HTTPS career URL form */}
      <form
        className="mt-5 space-y-4 border-t border-separator-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void runScrape();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            label="Career page URL (HTTPS)"
            placeholder="https://company.com/careers"
            value={url}
            onChange={setUrl}
            isDisabled={state.busy}
            fieldClassName="min-h-11"
          />
          <Input
            label="Employer name (optional)"
            placeholder="Auto-detected from page"
            value={companyName}
            onChange={setCompanyName}
            isDisabled={state.busy}
            fieldClassName="min-h-11"
          />
          <Input
            label="Default location (optional)"
            placeholder="e.g. Lagos, Nigeria"
            value={defaultLocation}
            onChange={setDefaultLocation}
            isDisabled={state.busy}
            fieldClassName="min-h-11"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-caption-1-semibold text-text-secondary">Execution:</span>
            <SegmentedControl
              aria-label="Career page scrape execution mode"
              selectedKeys={[mode]}
              onSelectionChange={(keys) => {
                const selected = [...keys][0] as "sync" | "queue" | undefined;
                if (selected) setMode(selected);
              }}
            >
              <SegmentedControlItem id="sync" className="min-h-11">
                Instant Sync
              </SegmentedControlItem>
              <SegmentedControlItem id="queue" className="min-h-11">
                Worker Queue
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={state.busy || !schedulingEnabled}
              leadingIcon={RiTimeLine}
              onClick={() => void scheduleCareerUrl(url.trim(), 24)}
            >
              Schedule daily auto-scrape
            </Button>
            <Button type="submit" disabled={state.busy} className="min-h-11">
              {state.busy ? "Scraping career page…" : "Scrape & save roles"}
            </Button>
          </div>
        </div>
      </form>

      {state.busy && (
        <div className="mt-4">
          <AgentThinking variant="wave" label={state.message || "Scanning career page…"} tone="accent" />
        </div>
      )}

      {!state.busy && state.error && (
        <p role="alert" className="mt-3 text-body-2-regular text-text-error-primary">
          {state.error}
        </p>
      )}

      {!state.busy && !state.error && state.message && (
        <p role="status" className="mt-3 text-body-2-regular text-text-secondary">
          {state.message}
        </p>
      )}

      {/* Preview of newly extracted roles */}
      {state.preview.length > 0 && (
        <div className="mt-4 border-t border-separator-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-body-medium text-text-primary">
              Extracted open roles ({state.preview.length} shown)
            </h3>
            <ButtonLink href="/dashboard/jobs" variant="secondary" className="min-h-11">
              View in Job discovery
            </ButtonLink>
          </div>
          <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {state.preview.map((role) => (
              <li
                key={`${role.title}:${role.applicationUrl}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-separator-border p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-body-2-medium text-text-primary">{role.title}</p>
                    {role.status === "new" && (
                      <Chip variant="caption" color="soft">New in database</Chip>
                    )}
                    {role.status === "existing" && (
                      <Chip variant="caption" color="soft">Already in database</Chip>
                    )}
                    {role.status === "failed" && (
                      <Chip variant="caption" color="soft">Save failed</Chip>
                    )}
                  </div>
                  <p className="truncate text-caption-1-regular text-text-secondary">
                    {role.company}
                    {role.location ? ` · ${role.location}` : ""} · {role.remoteType}
                  </p>
                </div>
                <ButtonLink
                  href={role.applicationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="secondary"
                  className="min-h-11 shrink-0"
                  trailingIcon={RiExternalLinkLine}
                >
                  Apply
                  <span className="sr-only"> (opens in a new tab)</span>
                </ButtonLink>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Active scheduled career-page scrapers */}
      <div className="mt-5 border-t border-separator-border pt-4">
        <h3 className="text-body-medium text-text-primary">Scheduled Career Pages</h3>
        {schedules.length === 0 ? (
          <p className="mt-1.5 text-caption-1-regular text-text-secondary">
            No career pages scheduled yet. Pick a curated portal above or paste any employer career URL and click “Schedule daily auto-scrape”.
          </p>
        ) : (
          <ul className="mt-2.5 grid gap-2">
            {schedules.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator-border p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-body-2-regular text-text-primary">{item.url}</p>
                  <p className="text-caption-1-regular text-text-secondary">
                    {item.enabled ? `Active · Every ${item.intervalHours}h` : "Disabled"}
                    {(() => {
                      const scraped = scrapedSites[siteHost(item.url)];
                      return scraped
                        ? ` · Scraped · ${scraped.roles} role${scraped.roles === 1 ? "" : "s"} in database · last ${formatScrapedDate(scraped.lastScrapedAt)}`
                        : " · Not scraped yet";
                    })()}
                  </p>
                </div>
                {item.enabled ? (
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={state.busy}
                    onClick={() => void disableScheduledUrl(item.id)}
                  >
                    Disable
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={state.busy}
                    onClick={() => void scheduleCareerUrl(item.url, item.intervalHours)}
                  >
                    Re-enable
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
