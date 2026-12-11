"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiBriefcaseLine,
  RiCrosshair2Line,
  RiExternalLinkLine,
  RiMapPinLine,
  RiRefreshLine,
  RiSparklingLine,
} from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@/components/base/modal/modal";
import { Popover, PopoverHeader, PopoverTrigger } from "@/components/base/popover/popover";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { Skeleton, SkeletonText } from "@/components/base/skeleton/skeleton";
import { formatSalaryRange } from "@/features/jobs/components/JobDetailDrawer";
import type { RegionScope } from "@/lib/validations/job";
import {
  jobListingResponseSchema,
  type JobListing,
} from "@/lib/validations/jobListing";
import { getJobFreshness } from "@/services/jobs/techStackExtractor";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cx } from "@/utils/cx";

type ArrangementFilter = "ANY" | "REMOTE_ONLY" | "HYBRID" | "ONSITE";

interface ActiveLocation {
  label: string;
  searchTerm: string;
  regionScope: RegionScope;
  source: "edge" | "ip" | "timezone" | "default" | "manual";
}

type FeedState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: JobListing[]; total: number };

type DetailState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; description: string };

const ARRANGEMENT_LABELS: Record<JobListing["remoteType"], string> = {
  REMOTE_ONLY: "Remote",
  HYBRID: "Hybrid",
  ONSITE: "On-site",
  ANY: "Flexible",
};

const QUICK_LOCATIONS: Array<{
  label: string;
  searchTerm: string;
  regionScope: RegionScope;
}> = [
  { label: "Lagos, Nigeria", searchTerm: "Lagos", regionScope: "EMEA" },
  { label: "London, UK", searchTerm: "London", regionScope: "EMEA" },
  { label: "Nairobi, Kenya", searchTerm: "Nairobi", regionScope: "EMEA" },
  { label: "New York, US", searchTerm: "New York", regionScope: "US" },
  { label: "Worldwide", searchTerm: "", regionScope: "WORLDWIDE" },
];

function cleanJobDescription(raw: string): string {
  return raw
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function cleanSummaryText(raw: string): string {
  return raw
    .replace(/\*{1,3}|_{1,3}|`+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatPlatformLabel(platform: JobListing["atsPlatform"]): string {
  return platform === "OTHER" ? "Job board" : platform;
}

function CompanyMonogram({ company }: { company: string }) {
  const initial = (company.trim().slice(0, 2) || "HD").toUpperCase();

  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#16213A] text-caption-1-semibold text-white"
    >
      {initial}
    </span>
  );
}

export function Audience() {
  const [filter, setFilter] = useState<ArrangementFilter>("ANY");
  const [expanded, setExpanded] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [locationNonce, setLocationNonce] = useState(0);
  const [locationReady, setLocationReady] = useState(false);
  const [activeLocation, setActiveLocation] = useState<ActiveLocation>({
    label: "Lagos, Nigeria",
    searchTerm: "Lagos",
    regionScope: "EMEA",
    source: "default",
  });
  const [customCityInput, setCustomCityInput] = useState("");
  const [feedState, setFeedState] = useState<FeedState>({ status: "loading" });
  const [selectedJob, setSelectedJob] = useState<JobListing | null>(null);
  const [detailState, setDetailState] = useState<DetailState>({ status: "idle" });
  const [detailNonce, setDetailNonce] = useState(0);
  const discoveredLocationsRef = useRef<Set<string>>(new Set());

  const headerRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.65,
    start: "top 88%",
  });

  // Detect visitor location via edge geo headers, public IP, or browser IANA timezone
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function detectLocation() {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
        const params = new URLSearchParams();
        if (tz) params.set("tz", tz);
        const res = await fetch(`/api/locations/detect?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (res.ok) {
          const json = (await res.json()) as {
            location?: {
              label?: string;
              searchTerm?: string;
              regionScope?: RegionScope;
              source?: "edge" | "ip" | "timezone" | "default";
            };
          };
          if (!cancelled && json.location?.label) {
            setActiveLocation({
              label: json.location.label,
              searchTerm: json.location.searchTerm ?? "",
              regionScope: json.location.regionScope ?? "WORLDWIDE",
              source: json.location.source ?? "default",
            });
          }
        }
      } catch {
        // Keep default fallback when detection is aborted or offline
      } finally {
        if (!cancelled) {
          setLocationReady(true);
        }
      }
    }

    void detectLocation();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [locationNonce]);

  useEffect(() => {
    if (!locationReady) return;
    let cancelled = false;
    const controller = new AbortController();

    async function loadJobs() {
      try {
        const params = new URLSearchParams({ limit: "6", page: "1" });
        if (filter === "ANY") {
          params.set("mix", "local_remote");
          if (activeLocation.searchTerm) {
            params.set("localLocation", activeLocation.searchTerm);
          }
          params.set("regionScope", activeLocation.regionScope);
        } else if (filter === "REMOTE_ONLY") {
          params.set("remoteType", "REMOTE_ONLY");
          params.set("regionScope", activeLocation.regionScope);
        } else {
          params.set("remoteType", filter);
          if (activeLocation.searchTerm) {
            params.set("location", activeLocation.searchTerm);
          }
        }

        let res = await fetch(`/api/jobs?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("Live job listings are temporarily unavailable.");
        }
        let raw = await res.json();
        let parsed = jobListingResponseSchema.safeParse(raw);

        // If local Hybrid/On-site has 0 postings for this city, broaden cleanly
        if (
          parsed.success &&
          parsed.data.items.length === 0 &&
          (filter === "HYBRID" || filter === "ONSITE") &&
          activeLocation.searchTerm
        ) {
          const fallbackParams = new URLSearchParams({
            limit: "6",
            page: "1",
            remoteType: filter,
          });
          res = await fetch(`/api/jobs?${fallbackParams.toString()}`, {
            signal: controller.signal,
            cache: "no-store",
          });
          if (res.ok) {
            raw = await res.json();
            parsed = jobListingResponseSchema.safeParse(raw);
          }
        }

        if (!parsed.success) {
          throw new Error("Unable to parse job listings.");
        }
        if (!cancelled) {
          setFeedState({
            status: "ready",
            items: parsed.data.items,
            total: parsed.data.pagination.total,
          });

          const locTerm = activeLocation.searchTerm.trim().toLowerCase();
          if (locTerm) {
            const localMatchCount = parsed.data.items.filter((item) =>
              (item.location ?? "").toLowerCase().includes(locTerm)
            ).length;
            if (localMatchCount < 2 && !discoveredLocationsRef.current.has(locTerm)) {
              discoveredLocationsRef.current.add(locTerm);
              void fetch("/api/jobs/discover-location", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ location: activeLocation.label }),
                signal: controller.signal,
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((resData: { saved?: number } | null) => {
                  if (!cancelled && (resData?.saved ?? 0) > 0) {
                    setReloadNonce((n) => n + 1);
                  }
                })
                .catch(() => {});
            }
          }
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        setFeedState({
          status: "error",
          message:
            err instanceof Error
              ? err.message
              : "Could not load live job postings.",
        });
      }
    }

    void loadJobs();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [filter, reloadNonce, locationReady, activeLocation]);

  useEffect(() => {
    if (!selectedJob) return;
    let cancelled = false;
    const controller = new AbortController();
    const jobId = selectedJob.id;

    async function loadDetail() {
      try {
        const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("Could not load full role description.");
        }
        const json = (await res.json()) as { job?: { description?: string } };
        const text = cleanJobDescription(json.job?.description ?? "");
        if (!cancelled) {
          setDetailState({ status: "ready", description: text });
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        setDetailState({
          status: "error",
          message:
            err instanceof Error
              ? err.message
              : "Could not load full role description.",
        });
      }
    }

    void loadDetail();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedJob, detailNonce]);

  const handleFilterChange = (next: ArrangementFilter) => {
    if (next === filter) return;
    setExpanded(false);
    setFeedState({ status: "loading" });
    setFilter(next);
  };

  const applyManualLocation = (loc: {
    label: string;
    searchTerm: string;
    regionScope: RegionScope;
  }) => {
    setExpanded(false);
    setFeedState({ status: "loading" });
    setActiveLocation({ ...loc, source: "manual" });
  };

  const handleCustomCitySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const city = customCityInput.trim();
    if (!city) return;
    setCustomCityInput("");
    applyManualLocation({
      label: city,
      searchTerm: city,
      regionScope: "WORLDWIDE",
    });
  };

  const handleRedetectLocation = () => {
    setExpanded(false);
    setFeedState({ status: "loading" });
    setLocationReady(false);
    setLocationNonce((n) => n + 1);
  };

  const handleRetryFeed = () => {
    setFeedState({ status: "loading" });
    setReloadNonce((n) => n + 1);
  };

  const openJobDetail = (job: JobListing) => {
    setDetailState({ status: "loading" });
    setSelectedJob(job);
  };

  const closeJobDetail = () => {
    setSelectedJob(null);
    setDetailState({ status: "idle" });
  };

  const retryJobDetail = () => {
    setDetailState({ status: "loading" });
    setDetailNonce((n) => n + 1);
  };

  const selectedSalary = selectedJob
    ? formatSalaryRange(selectedJob.salaryMin, selectedJob.salaryMax)
    : null;

  return (
    <section
      id="live-roles"
      className="relative scroll-mt-24 border-b border-[#E5E1D8]/60 bg-white py-14 sm:py-24"
    >
      <div className="relative z-20 mx-auto max-w-[1140px] px-4 sm:px-6">
        <div
          ref={headerRef}
          className="mb-8 sm:mb-10 flex flex-col gap-5 sm:gap-6 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="max-w-2xl">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="inline-block rounded-full border border-[#E5E1D8] bg-[#FAF7F0] px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A]">
                Live open roles
              </span>
              <PopoverTrigger>
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  leadingIcon={RiMapPinLine}
                  className="min-h-10 rounded-full"
                >
                  {activeLocation.searchTerm
                    ? `${activeLocation.label} + Remote`
                    : "Worldwide Remote"}
                </Button>
                <Popover showArrow className="w-[min(20rem,calc(100vw-2rem))]">
                  <PopoverHeader
                    title="Your feed location"
                    description={
                      activeLocation.source === "edge" || activeLocation.source === "ip"
                        ? "Detected from your connection. Mixes local roles near you with relevant remote postings."
                        : activeLocation.source === "timezone"
                          ? "Detected from your browser timezone. Mixes local roles with relevant remote postings."
                          : "Choose a city or re-detect your location."
                    }
                  />
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_LOCATIONS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyManualLocation(preset)}
                          className={cx(
                            "min-h-8 rounded-full border px-2.5 text-caption-1-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                            activeLocation.label === preset.label
                              ? "border-transparent bg-button-primary text-text-white"
                              : "border-border-button-default bg-background-secondary-default text-text-secondary hover:text-text-primary"
                          )}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <form onSubmit={handleCustomCitySubmit} className="flex gap-1.5">
                      <input
                        type="text"
                        value={customCityInput}
                        onChange={(e) => setCustomCityInput(e.target.value)}
                        placeholder="Enter city (e.g. Abuja, Berlin)"
                        aria-label="Enter city or country"
                        className="h-9 min-w-0 flex-1 rounded-xl border border-border-button-default bg-background-secondary-default px-3 text-body-2-regular text-text-primary placeholder:text-text-placeholder focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                      />
                      <Button type="submit" variant="primary" size="small" className="min-h-9">
                        Set
                      </Button>
                    </form>
                    <Button
                      type="button"
                      variant="ghost"
                      size="small"
                      leadingIcon={RiCrosshair2Line}
                      className="min-h-9 w-full justify-start"
                      onClick={handleRedetectLocation}
                    >
                      Auto-detect my location
                    </Button>
                  </div>
                </Popover>
              </PopoverTrigger>
            </div>
            <h2
              className="text-3xl font-bold leading-[1.12] tracking-[-0.02em] text-[#16213A] sm:text-5xl"
              style={{ textWrap: "balance" }}
            >
              Real roles waiting{" "}
              <span className="font-serif font-normal italic text-[#2D5F8A]">
                in Hunt Deck
              </span>
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#5B6478] sm:text-base">
              Showing a fresh mix of roles near{" "}
              <strong className="font-semibold text-[#16213A]">{activeLocation.label}</strong>{" "}
              and remote openings. Sign up and upload your resume to unlock personalized match scores.
            </p>
          </div>

          <div className="w-full overflow-x-auto pb-1 lg:w-auto lg:overflow-visible lg:pb-0">
            <SegmentedControl
              aria-label="Filter live roles by work arrangement"
              selectedKeys={[filter]}
              className="w-full sm:w-auto"
              onSelectionChange={(keys) => {
                const first = keys.values().next().value;
                if (
                  first === "ANY" ||
                  first === "REMOTE_ONLY" ||
                  first === "HYBRID" ||
                  first === "ONSITE"
                ) {
                  handleFilterChange(first);
                }
              }}
            >
              <SegmentedControlItem id="ANY" className="min-h-10 flex-1 sm:flex-initial">
                <span className="sm:hidden">All</span>
                <span className="hidden sm:inline">Local + Remote</span>
              </SegmentedControlItem>
              <SegmentedControlItem id="REMOTE_ONLY" className="min-h-10 flex-1 sm:flex-initial">
                Remote
              </SegmentedControlItem>
              <SegmentedControlItem id="HYBRID" className="min-h-10 flex-1 sm:flex-initial">
                Hybrid
              </SegmentedControlItem>
              <SegmentedControlItem id="ONSITE" className="min-h-10 flex-1 sm:flex-initial">
                On-site
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
        </div>

        {feedState.status === "loading" && (
          <div
            role="status"
            aria-label="Loading live job postings"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            {Array.from({ length: 3 }, (_, i) => (
              <div
                key={i}
                className="flex flex-col justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Skeleton shape="rect" className="size-8 rounded-xl" />
                      <Skeleton shape="text" className="h-3.5 w-28" />
                    </div>
                    <Skeleton shape="rect" className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton shape="text" className="h-5 w-4/5" />
                  <SkeletonText lines={2} />
                </div>
                <Skeleton shape="rect" className="h-11 w-full rounded-xl" />
              </div>
            ))}
          </div>
        )}

        {feedState.status === "error" && (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-6 sm:flex-row sm:items-center"
          >
            <div>
              <h3 className="text-headline-medium text-text-primary">
                Live roles couldn&apos;t load right now
              </h3>
              <p className="mt-1 text-body-2-regular text-text-secondary">
                {feedState.message}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                leadingIcon={RiRefreshLine}
                className="min-h-11"
                onClick={handleRetryFeed}
              >
                Try again
              </Button>
              <ButtonLink
                href="/signup"
                variant="primary"
                trailingIcon={RiArrowRightLine}
                className="min-h-11"
              >
                Sign up to explore
              </ButtonLink>
            </div>
          </div>
        )}

        {feedState.status === "ready" && feedState.items.length === 0 && (
          <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-6 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-headline-medium text-text-primary">
                No {filter === "ANY" ? "live" : ARRANGEMENT_LABELS[filter].toLowerCase()} roles in this preview slice
              </h3>
              <p className="mt-1 text-body-2-regular text-text-secondary">
                Reset the arrangement filter or sign up to search the full ATS &amp; global catalog.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {filter !== "ANY" && (
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => handleFilterChange("ANY")}
                >
                  Show all roles
                </Button>
              )}
              <ButtonLink
                href="/signup"
                variant="primary"
                trailingIcon={RiArrowRightLine}
                className="min-h-11"
              >
                Sign up free
              </ButtonLink>
            </div>
          </div>
        )}

        {feedState.status === "ready" && feedState.items.length > 0 && (() => {
          const hasMoreRows = feedState.items.length > 3;
          const visibleItems = expanded ? feedState.items : feedState.items.slice(0, 3);
          return (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleItems.map((job) => {
                  const freshness = getJobFreshness(job.postedAt);
                  const salary = formatSalaryRange(job.salaryMin, job.salaryMax);
                  const summary = job.companySummary ? cleanSummaryText(job.companySummary) : null;
                  return (
                    <article
                      key={job.id}
                      className="group flex flex-col justify-between gap-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2D5F8A]/40 hover:shadow-lg"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <CompanyMonogram company={job.company} />
                            <div className="min-w-0">
                              <p className="truncate text-body-2-medium text-text-primary">
                                {job.company}
                              </p>
                              <p className="truncate text-caption-1-regular text-text-tertiary">
                                {formatPlatformLabel(job.atsPlatform)}
                              </p>
                            </div>
                          </div>
                          {job.remoteType === "REMOTE_ONLY" ? (
                            <Chip variant="caption" color="blue">
                              Remote
                            </Chip>
                          ) : freshness ? (
                            <Chip
                              variant="caption"
                              color={freshness.isHighlight ? "lime" : "soft"}
                            >
                              {freshness.label}
                            </Chip>
                          ) : (
                            <Chip variant="caption" color="soft">
                              {job.atsPlatform === "OTHER" ? "Live" : "Direct ATS"}
                            </Chip>
                          )}
                        </div>

                        <div>
                          <h3 className="line-clamp-2 text-title-3-semibold text-text-primary">
                            <button
                              type="button"
                              onClick={() => openJobDetail(job)}
                              className="text-start transition-colors hover:text-[#2D5F8A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                            >
                              {job.title}
                            </button>
                          </h3>
                          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-2-regular text-text-secondary">
                            <span className="inline-flex items-center gap-1">
                              <RiMapPinLine className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
                              <span className="max-w-44 truncate">
                                {job.location || ARRANGEMENT_LABELS[job.remoteType]}
                              </span>
                            </span>
                            <span>·</span>
                            <span>{ARRANGEMENT_LABELS[job.remoteType]}</span>
                            {salary && (
                              <>
                                <span>·</span>
                                <span className="font-mono text-caption-1-semibold text-text-primary">
                                  {salary}
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        {summary && (
                          <p className="line-clamp-2 text-body-2-regular text-text-secondary">
                            {summary}
                          </p>
                        )}

                        {job.techStack && job.techStack.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {job.techStack.slice(0, 4).map((tag) => (
                              <Chip key={`${job.id}-${tag}`} variant="caption" color="soft">
                                {tag}
                              </Chip>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-separator-border pt-3">
                        <Button
                          type="button"
                          variant="secondary"
                          size="small"
                          className="min-h-11 flex-1"
                          onClick={() => openJobDetail(job)}
                        >
                          Expand role
                        </Button>
                        <ButtonLink
                          href="/signup"
                          variant="ghost"
                          size="small"
                          className="min-h-11"
                          trailingIcon={RiArrowRightLine}
                        >
                          Sign up
                        </ButtonLink>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Bottom Expand & Conversion Banner */}
              <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-3xl border border-[#E5E1D8] bg-[#FAF7F0] p-5 sm:flex-row sm:items-center sm:p-6">
                <div>
                  <p className="text-body-medium text-[#16213A]">
                    Showing {visibleItems.length} of {feedState.total.toLocaleString()} live postings in Hunt Deck
                  </p>
                  <p className="mt-1 text-body-2-regular text-[#5B6478]">
                    Create a free account and upload your resume to see personalized match scores and tailor your application in one click.
                  </p>
                </div>
                <div className="flex w-full sm:w-auto shrink-0 flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                  {hasMoreRows && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11 w-full sm:w-auto justify-center"
                      trailingIcon={expanded ? RiArrowUpSLine : RiArrowDownSLine}
                      aria-expanded={expanded}
                      onClick={() => setExpanded((prev) => !prev)}
                    >
                      {expanded ? "Show 1 row" : `Show ${feedState.items.length - 3} more`}
                    </Button>
                  )}
                  <ButtonLink
                    href="/signup"
                    variant="primary"
                    className="min-h-11 w-full sm:w-auto justify-center"
                    trailingIcon={RiArrowRightLine}
                  >
                    Sign up for more roles
                  </ButtonLink>
                </div>
              </div>
            </>
          );
        })()}
      </div>

      {/* Expandable Live Role Detail Modal */}
      <Modal
        isOpen={selectedJob !== null}
        onOpenChange={(open) => {
          if (!open) closeJobDetail();
        }}
        size="lg"
      >
        {selectedJob ? (
          <>
            <ModalHeader
              icon={RiBriefcaseLine}
              title={selectedJob.title}
              description={
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{selectedJob.company}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <RiMapPinLine className="size-3.5" aria-hidden="true" />
                    {selectedJob.location || ARRANGEMENT_LABELS[selectedJob.remoteType]}
                  </span>
                  <span>·</span>
                  <span>{formatPlatformLabel(selectedJob.atsPlatform)}</span>
                </span>
              }
            />

            <ModalBody className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Chip variant="caption" color="soft">
                  {ARRANGEMENT_LABELS[selectedJob.remoteType]}
                </Chip>
                {selectedSalary && (
                  <Chip variant="caption" color="lime">
                    {selectedSalary}
                  </Chip>
                )}
                {selectedJob.techStack?.map((tag) => (
                  <Chip key={`modal-${selectedJob.id}-${tag}`} variant="caption" color="soft">
                    {tag}
                  </Chip>
                ))}
              </div>

              {/* Honest Sign-Up Prompt Instead of Fake Fit Score */}
              <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E5E1D8] bg-[#FAF7F0] p-4 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <p className="text-body-2-medium text-[#16213A]">
                    Want your personalized fit score &amp; tailored resume for this role?
                  </p>
                  <p className="text-caption-1-regular text-[#5B6478]">
                    Match scores are calculated only against your own uploaded resume — sign up free to compare and tailor.
                  </p>
                </div>
                <ButtonLink
                  href="/signup"
                  variant="primary"
                  size="small"
                  leadingIcon={RiSparklingLine}
                  className="min-h-11 shrink-0"
                >
                  Sign up free
                </ButtonLink>
              </div>

              <div className="space-y-2 border-t border-separator-border pt-4">
                <h3 className="text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
                  Role description
                </h3>

                {detailState.status === "loading" && (
                  <div className="space-y-2 pt-1">
                    <SkeletonText lines={6} />
                  </div>
                )}

                {detailState.status === "error" && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-error-default bg-background-secondary-default p-4"
                  >
                    <p className="text-body-2-regular text-text-error-primary">
                      {detailState.message}
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="small"
                      leadingIcon={RiRefreshLine}
                      className="min-h-11"
                      onClick={retryJobDetail}
                    >
                      Retry
                    </Button>
                  </div>
                )}

                {detailState.status === "ready" && (
                  detailState.description.length > 0 ? (
                    <div
                      className={cx(
                        "max-h-[42vh] overflow-y-auto whitespace-pre-wrap rounded-2xl border border-border-button-default bg-background-secondary-default p-4 text-body-2-regular leading-relaxed text-text-secondary"
                      )}
                    >
                      {detailState.description}
                    </div>
                  ) : (
                    <p className="text-body-2-regular text-text-tertiary">
                      Full description was not included in this listing. Use &ldquo;Original posting&rdquo; below to inspect the source page.
                    </p>
                  )
                )}
              </div>
            </ModalBody>

            <ModalFooter className="sm:justify-between">
              <ButtonLink
                href={selectedJob.applicationUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="ghost"
                trailingIcon={RiExternalLinkLine}
                className="min-h-11"
              >
                Original posting
              </ButtonLink>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11"
                  onClick={closeJobDetail}
                >
                  Close
                </Button>
                <ButtonLink
                  href="/signup"
                  variant="primary"
                  trailingIcon={RiArrowRightLine}
                  className="min-h-11"
                >
                  Sign up to tailor &amp; apply
                </ButtonLink>
              </div>
            </ModalFooter>
          </>
        ) : null}
      </Modal>
    </section>
  );
}
