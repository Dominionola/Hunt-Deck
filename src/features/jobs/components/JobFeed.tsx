"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  RiRefreshLine,
  RiExternalLinkLine,
  RiEqualizerLine,
  RiCloseLine,
  RiBuildingLine,
  RiBriefcaseLine,
  RiFilter3Line,
  RiStarLine,
  RiAddLine,
  RiBookmarkLine,
  RiBookmarkFill,
  RiEyeOffLine,
} from "@remixicon/react";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { SearchField } from "@/components/base/search-field/search-field";
import { Skeleton, SkeletonText } from "@/components/base/skeleton/skeleton";
import { Chip } from "@/components/base/badges/chip";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@/components/base/modal/modal";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { jobListingResponseSchema, jobListingSchema } from "@/lib/validations/jobListing";
import type { ProfilePreferencesInput } from "@/lib/validations/profile";
import { getJobFreshness, POPULAR_TECH_STACK_FILTERS } from "@/services/jobs/techStackExtractor";
import { expandLocationSearchTerms, isGlobalRemoteLocationTag } from "@/services/jobs/locationFilter";
import { applyLinkLabel } from "@/services/jobs/applySource";
import {
  detectDirectAtsFromUrl,
  extractCompanyOneLiner,
  formatCleanLocation,
} from "@/services/jobs/jobPresentationCleaner";
import {
  extractResumeKeywords,
  interleaveAndRankFeed,
  scoreExternalJobFit,
} from "@/services/jobs/supplementalMatchScorer";
import { PreferencesDrawer } from "./PreferencesDrawer";
import { ImportExternalJobModal } from "./ImportExternalJobModal";
import { LocationTagSelector } from "./LocationTagSelector";
import {
  JobDetailDrawer,
  formatSalaryRange,
  type DrawerJobItem,
} from "./JobDetailDrawer";
import { cx } from "@/utils/cx";
import { z } from "zod";

const panel = "min-w-0 w-full overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-6";
type FeedItem = DrawerJobItem & {
  companyLogo?: string | null;
  companySummary?: string | null;
  isFallbackCatalog?: boolean;
};

function EmployerAvatar({ company, logo }: { company: string; logo?: string | null }) {
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (company.trim().charAt(0) || "?").toUpperCase();

  if (logo && !imgFailed) {
    return (
      <img
        src={logo}
        alt={`${company} logo`}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="size-7 shrink-0 rounded-lg border border-border-button-default bg-background-primary-default object-contain p-0.5"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border-button-default bg-background-secondary-default text-caption-1-semibold text-text-secondary"
    >
      {initial}
    </span>
  );
}
type FeedState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: FeedItem[]; total: number; personalization?: string; expandedCount?: number };

const freehireResponseSchema = z.object({
  success: z.literal(true),
  totalAvailable: z.number().int().nonnegative(),
  items: z.array(
    jobListingSchema.extend({
      description: z.string().optional(),
      publicSlug: z.string(),
      sourceName: z.string(),
    })
  ),
});

type SuggestionsState = {
  targetTitles: string[];
  companies: string[];
  roles: string[];
};

const DEFAULT_PREFERENCES: ProfilePreferencesInput = {
  remotePreference: "ANY",
  preferredLocations: [],
  targetTitles: [],
  minSalary: null,
  emailDigestEnabled: true,
  emailDigestDay: 1,
  emailDigestHour: 9,
  emailDigestTimezone: "UTC",
};

const ARRANGEMENT_LABELS: Record<ProfilePreferencesInput["remotePreference"], string> = {
  ANY: "Any arrangement",
  REMOTE_ONLY: "Remote",
  HYBRID: "Hybrid",
  ONSITE: "On-site",
};

const YC_COMPANIES = new Set([
  "resend",
  "supabase",
  "posthog",
  "modal",
  "replit",
  "clerk",
]);

const RECENTLY_FUNDED_COMPANIES = new Set([
  "linear",
  "vercel",
  "cursor",
  "langchain",
  "posthog",
  "resend",
  "supabase",
  "modal",
  "replit",
  "clerk",
]);

export function JobFeed() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"recent" | "personalized">("personalized");
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [savingExternalId, setSavingExternalId] = useState<string | null>(null);
  const [bookmarkingId, setBookmarkingId] = useState<string | null>(null);
  const [hiddenJobIds, setHiddenJobIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = window.localStorage.getItem("huntdeck:hidden-jobs");
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === "string")) : new Set();
    } catch {
      return new Set();
    }
  });
  const [detailJob, setDetailJob] = useState<FeedItem | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [remoteOverride, setRemoteOverride] = useState<ProfilePreferencesInput["remotePreference"] | null>(null);
  const [selectedTitles, setSelectedTitles] = useState<string[]>([]);
  const [selectedStack, setSelectedStack] = useState<string[]>([]);
  const [africaOnly, setAfricaOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<"all" | "ats" | "startup" | "remote">("all");
  const [sortBy, setSortBy] = useState<"recommended" | "recent">("recommended");
  const [filtersModalOpen, setFiltersModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [excludedKeywords, setExcludedKeywords] = useState("");
  const [jobTypeFilter, setJobTypeFilter] = useState<"ALL" | "FULL_TIME" | "CONTRACT" | "INTERNSHIP">("ALL");
  const [experienceFilter, setExperienceFilter] = useState<"ALL" | "ENTRY" | "MID" | "SENIOR">("ALL");
  const [minSalaryFilter, setMinSalaryFilter] = useState<number>(0);
  const [visaOnly, setVisaOnly] = useState(false);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);

  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionsState>({
    targetTitles: [],
    companies: [],
    roles: [],
  });
  const searchBoxRef = useRef<HTMLDivElement>(null);

  const preferencesQuery = useQuery({
    queryKey: ["profile", "preferences"],
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/profile/preferences", { signal });
      if (!res.ok) return DEFAULT_PREFERENCES;
      const data = (await res.json()) as { preferences?: ProfilePreferencesInput };
      return data.preferences ?? DEFAULT_PREFERENCES;
    },
    staleTime: 5 * 60_000,
  });

  const preferences = preferencesQuery.data ?? DEFAULT_PREFERENCES;
  const prefsLoaded = preferencesQuery.isSuccess;

  const resumeKeywordsQuery = useQuery({
    queryKey: ["resume", "primary-keywords"],
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/resumes", { signal });
      if (!res.ok) return [] as string[];
      const data = (await res.json()) as { resume?: { parsedData?: unknown } | null };
      return extractResumeKeywords(data.resume?.parsedData);
    },
    staleTime: 5 * 60_000,
  });

  const resumeKeywords = useMemo(
    () => resumeKeywordsQuery.data ?? [],
    [resumeKeywordsQuery.data]
  );

  const pipelineAppsQuery = useQuery({
    queryKey: ["applications", "stages"],
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/applications", { signal });
      if (!res.ok) return [] as Array<{ jobId?: string; company: string; role: string; stage: string }>;
      const data = (await res.json()) as {
        applications?: Array<{ jobId?: string; company: string; role: string; stage: string }>;
      };
      return Array.isArray(data.applications) ? data.applications : [];
    },
    staleTime: 60_000,
  });

  const crmStageByJobKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const app of pipelineAppsQuery.data ?? []) {
      if (app.jobId) map.set(`id:${app.jobId}`, app.stage);
      map.set(
        `title:${app.company.trim().toLowerCase()}::${app.role.trim().toLowerCase()}`,
        app.stage
      );
    }
    return map;
  }, [pipelineAppsQuery.data]);

  useEffect(() => {
    if (!suggestionsOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setSuggestionsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSuggestionsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [suggestionsOpen]);

  useEffect(() => {
    if (!suggestionsOpen) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(
            `/api/jobs/suggestions?q=${encodeURIComponent(search.trim())}`,
            { signal: controller.signal }
          );
          if (!res.ok) return;
          const data = (await res.json()) as SuggestionsState;
          if (!controller.signal.aborted) {
            setSuggestions(data);
          }
        } catch {
          // Ignore non-critical autocomplete failure
        }
      })();
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, suggestionsOpen]);

  const feedQuery = useQuery({
    queryKey: [
      "jobs",
      "feed",
      mode,
      query,
      selectedTitles,
      selectedStack,
      remoteOverride,
      selectedLocations.join(","),
      excludedKeywords,
      jobTypeFilter,
      experienceFilter,
      minSalaryFilter,
      visaOnly,
      sortBy,
      page,
      preferences.targetTitles.join(","),
      preferences.remotePreference,
      preferences.minSalary ?? 0,
      preferences.preferredLocations.join(","),
    ],
    queryFn: async ({ signal }) => {
      const excludedTags = excludedKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const params = new URLSearchParams({
        limit: "20",
        page: String(page),
        ...(query ? { search: query } : {}),
        ...(selectedTitles.length > 0 ? { titles: selectedTitles.join(",") } : {}),
        ...(selectedStack.length > 0 ? { stack: selectedStack.join(",") } : {}),
        ...(remoteOverride ? { remoteType: remoteOverride } : {}),
        ...(selectedLocations.length > 0 ? { locations: selectedLocations.join(",") } : {}),
        ...(excludedTags.length > 0 ? { excludedKeywords: excludedTags.join(",") } : {}),
        ...(jobTypeFilter !== "ALL" ? { jobType: jobTypeFilter } : {}),
        ...(experienceFilter !== "ALL" ? { experience: experienceFilter } : {}),
        ...(minSalaryFilter > 0 ? { minSalary: String(minSalaryFilter) } : {}),
        ...(visaOnly ? { visaOnly: "true" } : {}),
        ...(sortBy === "recent" ? { sort: "recent" } : {}),
      });

      const endpoint = `/api/jobs${mode === "personalized" ? "/matches" : ""}?${params}`;
      const response = await fetch(endpoint, { signal });
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Your session expired. Sign in again.");
        }
        if (mode === "personalized") {
          const fallbackRes = await fetch(`/api/jobs?${params}`, { signal });
          if (fallbackRes.ok) {
            const fallbackData = jobListingResponseSchema.parse(await fallbackRes.json());
            return {
              items: fallbackData.items.map((item) => ({ ...item, isFallbackCatalog: true })) as FeedItem[],
              total: fallbackData.pagination.total,
              personalization: "incompatible_resume" as const,
              usedCatalogFallback: true,
            };
          }
        }
        throw new Error("Job listings could not be loaded. Please retry.");
      }
      const localData = jobListingResponseSchema.parse(await response.json());

      if (
        mode === "personalized" &&
        (localData.personalization === "no_resume" ||
          localData.personalization === "incompatible_resume" ||
          (localData.items.length === 0 && localData.pagination.total === 0))
      ) {
        const fallbackRes = await fetch(`/api/jobs?${params}`, { signal });
        if (fallbackRes.ok) {
          const fallbackData = jobListingResponseSchema.parse(await fallbackRes.json());
          if (fallbackData.items.length > 0) {
            return {
              items: fallbackData.items.map((item) => ({ ...item, isFallbackCatalog: true })) as FeedItem[],
              total: fallbackData.pagination.total,
              personalization: localData.personalization,
              usedCatalogFallback: true,
            };
          }
        }
      }

      return {
        items: localData.items as FeedItem[],
        total: localData.pagination.total,
        personalization: localData.personalization,
        usedCatalogFallback: false,
      };
    },
    staleTime: 2 * 60_000,
    placeholderData: keepPreviousData,
  });

  const supplementalQuery = useQuery({
    queryKey: [
      "jobs",
      "supplemental",
      query,
      selectedTitles.join(","),
      selectedStack.join(","),
      selectedLocations.join(","),
      remoteOverride,
      preferences.remotePreference,
      preferences.targetTitles[0] ?? "",
    ],
    queryFn: async ({ signal }) => {
      const baseQuery =
        query ||
        selectedTitles.join(" OR ") ||
        preferences.targetTitles[0] ||
        "Software Engineer";
      const locationTerm = selectedLocations.join(" OR ");
      const combinedQuery = [baseQuery, locationTerm, selectedStack.join(" ")]
        .filter(Boolean)
        .join(" ")
        .trim()
        .slice(0, 160);

      const effectiveWork = remoteOverride ?? preferences.remotePreference;
      const fhParams = new URLSearchParams({
        q: combinedQuery,
        limit: "12",
        offset: "0",
        ...(effectiveWork !== "ANY" ? { workMode: effectiveWork } : {}),
      });

      const remoteQuery = query ? `&q=${encodeURIComponent(query)}` : "";
      const globalLoc = selectedLocations[0] ? `&location=${encodeURIComponent(selectedLocations[0])}` : "";
      const [
        fhSettled,
        himalayasSettled,
        jobicySettled,
        arbeitnowSettled,
        remotiveSettled,
        weworkremotelySettled,
        globalSettled,
        hnSettled,
      ] = await Promise.allSettled([
        fetch(`/api/jobs/freehire?${fhParams}`, { signal }),
        fetch(`/api/jobs/remote-feeds?provider=himalayas&limit=8${remoteQuery}`, { signal }),
        fetch(`/api/jobs/remote-feeds?provider=jobicy&limit=8${remoteQuery}`, { signal }),
        fetch(`/api/jobs/remote-feeds?provider=arbeitnow&limit=8${remoteQuery}${globalLoc.replace("&location=", "&geo=")}`, { signal }),
        fetch(`/api/jobs/remote-feeds?provider=remotive&limit=8${remoteQuery}`, { signal }),
        fetch(`/api/jobs/remote-feeds?provider=weworkremotely&limit=8${remoteQuery}`, { signal }),
        fetch(`/api/jobs/global-search?limit=8&q=${encodeURIComponent(baseQuery)}${globalLoc}`, { signal }),
        fetch(`/api/jobs/hacker-news?limit=10${query ? `&search=${encodeURIComponent(query)}` : ""}`, { signal }),
        ...(selectedLocations[0]
          ? [
              fetch("/api/jobs/discover-location", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ location: selectedLocations[0] }),
                signal,
              }),
            ]
          : []),
      ]);

      const seen = new Set<string>();
      const supplemental: FeedItem[] = [];
      const pushUnique = (candidates: FeedItem[]) => {
        for (const item of candidates) {
          const k = `${item.company.trim().toLowerCase()}::${item.title.trim().toLowerCase()}`;
          if (seen.has(k)) continue;
          seen.add(k);
          supplemental.push(item);
        }
      };

      if (fhSettled.status === "fulfilled" && fhSettled.value.ok) {
        const fhData = freehireResponseSchema.safeParse(await fhSettled.value.json().catch(() => null));
        if (fhData.success) pushUnique(fhData.data.items);
      }

      for (const [remoteSettled, label] of [
        [himalayasSettled, "Remote Worldwide"],
        [jobicySettled, "Remote Worldwide"],
        [arbeitnowSettled, "International & EU"],
        [remotiveSettled, "Remote & Non-Tech"],
        [weworkremotelySettled, "We Work Remotely"],
        [globalSettled, "Global Search"],
      ] as const) {
        if (remoteSettled.status === "fulfilled" && remoteSettled.value.ok) {
          const raw = (await remoteSettled.value.json().catch(() => null)) as {
            items?: Array<{
              externalJobId?: string;
              title: string;
              company: string;
              companyLogo?: string | null;
              description: string;
              location: string | null;
              salaryMin?: number | null;
              salaryMax?: number | null;
              remoteType: "REMOTE_ONLY" | "HYBRID" | "ONSITE" | "ANY";
              applicationUrl: string;
              postedAt: string;
              techStack?: string[];
            }>;
          } | null;
          if (raw?.items) {
            pushUnique(
              raw.items.map((item, idx) => ({
                id: item.externalJobId || `${label.toLowerCase().replace(/\s+/g, "-")}-${idx}-${item.company}`,
                title: item.title,
                company: item.company,
                companyLogo: item.companyLogo ?? null,
                companySummary: extractCompanyOneLiner(item.company, item.description),
                description: item.description,
                location: formatCleanLocation(item.location) ?? item.location,
                salaryMin: item.salaryMin ?? null,
                salaryMax: item.salaryMax ?? null,
                remoteType: item.remoteType,
                atsPlatform: detectDirectAtsFromUrl(item.applicationUrl),
                applicationUrl: item.applicationUrl,
                postedAt: item.postedAt,
                techStack: item.techStack,
                sourceName: label,
                isExternalFeed: true,
              }))
            );
          }
        }
      }

      if (hnSettled.status === "fulfilled" && hnSettled.value.ok) {
        const hnRaw = (await hnSettled.value.json().catch(() => null)) as {
          jobs?: Array<{
            id?: string;
            externalJobId?: string;
            title: string;
            company: string;
            description: string;
            location: string | null;
            remoteType: "REMOTE_ONLY" | "HYBRID" | "ONSITE" | "ANY";
            applicationUrl: string;
            postedAt?: string;
          }>;
        } | null;
        if (hnRaw?.jobs) {
          pushUnique(
            hnRaw.jobs.slice(0, 10).map((item, idx) => ({
              id: item.externalJobId ?? item.id ?? `hn-${idx}-${item.company}`,
              title: item.title,
              company: item.company,
              companySummary: extractCompanyOneLiner(item.company, item.description),
              description: item.description,
              location: formatCleanLocation(item.location) ?? item.location,
              salaryMin: null,
              salaryMax: null,
              remoteType: item.remoteType,
              atsPlatform: "OTHER",
              applicationUrl: item.applicationUrl,
              postedAt: item.postedAt ?? new Date().toISOString(),
              sourceName: "Startup Hiring · Direct Contact",
              isExternalFeed: true,
            }))
          );
        }
      }

      return supplemental;
    },
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  const visibleItems = useMemo(() => {
    if (!feedQuery.data) return [];
    const localItems = feedQuery.data.items;
    const localKeys = new Set(
      localItems.map(
        (item) => `${item.company.trim().toLowerCase()}::${item.title.trim().toLowerCase()}`
      )
    );
    const queryTerm = query.trim().toLowerCase();
    const supplementalItems = (supplementalQuery.data ?? []).filter((item) => {
      if (localKeys.has(`${item.company.trim().toLowerCase()}::${item.title.trim().toLowerCase()}`)) {
        return false;
      }
      // With an active search, drop external listings that ignore or loosely
      // interpret the query term so off-topic roles cannot outrank matches.
      if (!queryTerm) return true;
      return (
        item.title.toLowerCase().includes(queryTerm) ||
        item.company.toLowerCase().includes(queryTerm)
      );
    });
    const allMerged = [...localItems, ...supplementalItems];

    const excludedList = excludedKeywords
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const expandedLocations = expandLocationSearchTerms(selectedLocations).map((t) => t.toLowerCase());
    const hasGlobalLocationTag = selectedLocations.some(isGlobalRemoteLocationTag);

    const filtered = allMerged.filter((item) => {
      if (hiddenJobIds.has(item.id)) return false;
      const textBlob = `${item.title} ${item.company} ${item.location ?? ""} ${(item.techStack ?? []).join(" ")}`.toLowerCase();

      if (expandedLocations.length > 0) {
        const locText = `${item.location ?? ""} ${item.title}`.toLowerCase();
        const matchesLoc =
          expandedLocations.some((term) => locText.includes(term)) ||
          (hasGlobalLocationTag && (item.remoteType === "REMOTE_ONLY" || item.sourceName === "Remote Worldwide"));
        if (!matchesLoc) return false;
      }

      if (excludedList.some((kw) => textBlob.includes(kw))) {
        return false;
      }
      if (africaOnly && !/\b(africa|nigeria|lagos|kenya|nairobi|ghana|south africa|egypt|worldwide|anywhere|global)\b/i.test(textBlob)) {
        return false;
      }
      if (jobTypeFilter === "INTERNSHIP" && !/\b(intern|internship)\b/i.test(item.title)) {
        return false;
      }
      if (jobTypeFilter === "CONTRACT" && !/\b(contract|freelance|part[- ]time)\b/i.test(textBlob)) {
        return false;
      }
      if (jobTypeFilter === "FULL_TIME" && /\b(intern|internship|contract|freelance)\b/i.test(item.title)) {
        return false;
      }
      if (experienceFilter === "ENTRY" && /\b(senior|staff|principal|lead|director|vp|manager)\b/i.test(item.title)) {
        return false;
      }
      if (experienceFilter === "SENIOR" && !/\b(senior|staff|principal|lead|architect)\b/i.test(item.title)) {
        return false;
      }
      if (minSalaryFilter > 0 && item.salaryMax != null && item.salaryMax < minSalaryFilter) {
        return false;
      }
      if (visaOnly && !/\b(visa|sponsor|relocation)\b/i.test(textBlob)) {
        return false;
      }

      if (sourceFilter === "all") return true;
      if (sourceFilter === "startup") {
        return (
          item.sourceName?.includes("Startup") ||
          item.sourceName?.includes("Direct Contact") ||
          YC_COMPANIES.has(item.company.trim().toLowerCase()) ||
          RECENTLY_FUNDED_COMPANIES.has(item.company.trim().toLowerCase()) ||
          /\b(yc|y combinator|seed|series [a-c]|startup)\b/i.test(`${item.title} ${item.company}`)
        );
      }
      if (sourceFilter === "remote") {
        return item.sourceName === "Remote Worldwide" || item.remoteType === "REMOTE_ONLY";
      }
      return !item.sourceName || item.sourceName === "Freehire";
    });

    const scoredFiltered = filtered.map((item) => {
      if (item.semanticSimilarity != null) return item;
      const fit = scoreExternalJobFit(item, {
        resumeKeywords,
        targetTitles: preferences.targetTitles,
        preferredRemote: remoteOverride ?? preferences.remotePreference,
      });
      return {
        ...item,
        semanticSimilarity: fit.score,
        matchesTargetRole: item.matchesTargetRole ?? fit.matchesTargetRole,
      };
    });

    if (sortBy === "recent") {
      return [...scoredFiltered].sort(
        (a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime(),
      );
    }

    return interleaveAndRankFeed(scoredFiltered);
  }, [
    feedQuery.data,
    query,
    sourceFilter,
    sortBy,
    excludedKeywords,
    jobTypeFilter,
    experienceFilter,
    minSalaryFilter,
    visaOnly,
    africaOnly,
    selectedLocations,
    supplementalQuery.data,
    resumeKeywords,
    preferences.targetTitles,
    preferences.remotePreference,
    remoteOverride,
    hiddenJobIds,
  ]);

  const state: FeedState = feedQuery.isPending
    ? { status: "loading" }
    : feedQuery.isError
      ? {
        status: "error",
        message:
          feedQuery.error instanceof Error && !(feedQuery.error instanceof z.ZodError)
            ? feedQuery.error.message
            : "Job listings could not be loaded. Please retry.",
      }
      : {
        status: "ready",
        items: visibleItems,
        total: visibleItems.length,
        personalization: feedQuery.data.personalization,
        expandedCount: (supplementalQuery.data?.length ?? 0) > 0 ? supplementalQuery.data?.length : undefined,
      };

  const refresh = () => {
    setSaveError(null);
    void feedQuery.refetch();
  };

  const saveAndTailorJob = async (publicSlug: string) => {
    setSavingSlug(publicSlug);
    setSaveError(null);
    try {
      const response = await fetch("/api/jobs/freehire/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicSlug }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? "Could not import posting for tailoring.");
      }
      const data = z.object({ jobId: z.string().min(1) }).parse(await response.json());
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      router.push(`/dashboard/tailor/${encodeURIComponent(data.jobId)}`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not import posting.");
      setSavingSlug(null);
    }
  };

  const saveAndTailorExternalJob = async (job: FeedItem) => {
    setSavingExternalId(job.id);
    setSaveError(null);
    try {
      const rawDesc = (job.description ?? "").trim();
      const description =
        rawDesc.length >= 30
          ? rawDesc
          : `${job.title} at ${job.company}. ${rawDesc} Source: ${job.sourceName ?? "External job feed"}.`.trim();

      const validUrl =
        job.applicationUrl.startsWith("http://") || job.applicationUrl.startsWith("https://")
          ? job.applicationUrl
          : "";

      const response = await fetch("/api/jobs/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import",
          url: validUrl,
          title: job.title,
          company: job.company,
          location: job.location ?? "",
          remoteType: job.remoteType,
          description,
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? "Could not import posting for tailoring.");
      }
      const data = z.object({ jobId: z.string().min(1) }).parse(await response.json());
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      router.push(`/dashboard/tailor/${encodeURIComponent(data.jobId)}`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not import posting.");
      setSavingExternalId(null);
    }
  };

  const hideJob = (jobId: string) => {
    setHiddenJobIds((prev) => {
      const next = new Set(prev);
      next.add(jobId);
      try {
        window.localStorage.setItem("huntdeck:hidden-jobs", JSON.stringify([...next]));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const unhideAllJobs = () => {
    setHiddenJobIds(new Set());
    try {
      window.localStorage.removeItem("huntdeck:hidden-jobs");
    } catch {
      // Ignore storage errors
    }
  };

  const bookmarkJob = async (job: FeedItem) => {
    setBookmarkingId(job.id);
    setSaveError(null);
    try {
      let resolvedJobId = job.id;
      if (job.publicSlug) {
        const res = await fetch("/api/jobs/freehire/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ publicSlug: job.publicSlug }),
        });
        if (!res.ok) throw new Error("Could not save job.");
        const data = (await res.json()) as { jobId: string };
        resolvedJobId = data.jobId;
      } else if (job.isExternalFeed) {
        const rawDesc = (job.description ?? "").trim();
        const description =
          rawDesc.length >= 30
            ? rawDesc
            : `${job.title} at ${job.company}. ${rawDesc} Source: ${job.sourceName ?? "External job feed"}.`.trim();
        const validUrl =
          job.applicationUrl.startsWith("http://") || job.applicationUrl.startsWith("https://")
            ? job.applicationUrl
            : "";
        const res = await fetch("/api/jobs/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "import",
            url: validUrl,
            title: job.title,
            company: job.company,
            location: job.location ?? "",
            remoteType: job.remoteType,
            description,
          }),
        });
        if (!res.ok) throw new Error("Could not save job.");
        const data = (await res.json()) as { jobId: string };
        resolvedJobId = data.jobId;
      }

      const appRes = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId: resolvedJobId,
          company: job.company,
          role: job.title,
          location: job.location ?? "Remote",
          stage: "saved",
          portalUrl: job.applicationUrl,
        }),
      });
      if (!appRes.ok) throw new Error("Could not bookmark job in CRM.");
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not bookmark job.");
    } finally {
      setBookmarkingId(null);
    }
  };

  const toggleStackPill = (tag: string) => {
    setSelectedStack((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
    setPage(1);
  };

  const toggleRolePill = (title: string) => {
    setSelectedTitles((prev) =>
      prev.some((t) => t.toLowerCase() === title.toLowerCase())
        ? prev.filter((t) => t.toLowerCase() !== title.toLowerCase())
        : [...prev, title]
    );
    setPage(1);
  };

  const applySearchSelection = (value: string) => {
    setSearch(value);
    setQuery(value.trim());
    setSuggestionsOpen(false);
    setPage(1);
  };

  const quickRemoveSavedLocation = async (target: string) => {
    const nextPrefs: ProfilePreferencesInput = {
      ...preferences,
      preferredLocations: preferences.preferredLocations.filter((l) => l !== target),
    };
    queryClient.setQueryData(["profile", "preferences"], nextPrefs);
    try {
      await fetch("/api/profile/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextPrefs),
      });
    } finally {
      setPage(1);
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    }
  };

  const effectiveArrangement = remoteOverride ?? preferences.remotePreference;
  const hasSuggestions =
    suggestions.targetTitles.length > 0 ||
    suggestions.companies.length > 0 ||
    suggestions.roles.length > 0;

  return (
    <div className="space-y-5 text-text-primary">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" aria-label="Listing order">
          <Button
            variant={mode === "personalized" ? "primary" : "secondary"}
            aria-pressed={mode === "personalized"}
            className="min-h-11"
            onClick={() => {
              setPage(1);
              setMode("personalized");
            }}
          >
            Resume similarity
          </Button>
          <Button
            variant={mode === "recent" ? "primary" : "secondary"}
            aria-pressed={mode === "recent"}
            className="min-h-11"
            onClick={() => {
              setPage(1);
              setMode("recent");
            }}
          >
            Recent listings
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            leadingIcon={RiFilter3Line}
            className="min-h-11"
            onClick={() => setFiltersModalOpen(true)}
          >
            {(() => {
              const count =
                (excludedKeywords.trim() ? 1 : 0) +
                (jobTypeFilter !== "ALL" ? 1 : 0) +
                (experienceFilter !== "ALL" ? 1 : 0) +
                (minSalaryFilter > 0 ? 1 : 0) +
                (visaOnly ? 1 : 0) +
                (africaOnly ? 1 : 0);
              return count > 0 ? `Filters · ${count}` : "Filters";
            })()}
          </Button>
          <Button
            variant="secondary"
            leadingIcon={RiEqualizerLine}
            className="min-h-11"
            onClick={() => setDrawerOpen(true)}
          >
            {[
              "Preferences",
              preferences.remotePreference !== "ANY"
                ? ARRANGEMENT_LABELS[preferences.remotePreference]
                : null,
              preferences.minSalary && preferences.minSalary > 0
                ? `$${Math.round(preferences.minSalary / 1000)}k+`
                : null,
              preferences.targetTitles.length > 0
                ? `${preferences.targetTitles.length} ${preferences.targetTitles.length === 1 ? "role" : "roles"}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Button>
          <Button
            variant="secondary"
            leadingIcon={RiAddLine}
            className="min-h-11"
            onClick={() => setImportModalOpen(true)}
          >
            Import job
          </Button>
          <Button
            variant="secondary"
            leadingIcon={RiRefreshLine}
            className="min-h-11"
            onClick={refresh}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-5">
        <form
          className="grid gap-3 md:grid-cols-[1fr_1fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            setSuggestionsOpen(false);
            setPage(1);
            setQuery(search.trim());
          }}
        >
          <div ref={searchBoxRef} className="relative min-w-0">
            <SearchField
              label="Search roles or companies"
              placeholder="e.g. Frontend, Linear, AI"
              shape="rounded"
              value={search}
              onFocus={() => setSuggestionsOpen(true)}
              onChange={(val) => {
                setSearch(val);
                setSuggestionsOpen(true);
              }}
              onClear={() => {
                setSearch("");
                setQuery("");
                setSuggestionsOpen(false);
                setPage(1);
              }}
              fieldClassName="min-h-11"
              maxLength={200}
            />
            {suggestionsOpen && hasSuggestions && (
              <div
                role="listbox"
                aria-label="Role and company suggestions"
                className="absolute start-0 end-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-border-button-default bg-background-primary-default p-2 shadow-lg"
              >
                {suggestions.targetTitles.length > 0 && (
                  <div className="mb-2">
                    <p className="px-2.5 py-1 text-caption-1-semibold text-text-tertiary">
                      Your target roles
                    </p>
                    {suggestions.targetTitles.map((item) => (
                      <button
                        key={`target-${item}`}
                        type="button"
                        role="option"
                        aria-selected={query === item}
                        onClick={() => applySearchSelection(item)}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-body-2-regular text-text-primary transition-colors hover:bg-background-secondary-hover"
                      >
                        <RiStarLine className="size-4 shrink-0 text-foreground-icon-secondary" />
                        <span className="truncate">{item}</span>
                      </button>
                    ))}
                  </div>
                )}

                {suggestions.companies.length > 0 && (
                  <div className="mb-2">
                    <p className="px-2.5 py-1 text-caption-1-semibold text-text-tertiary">
                      Companies
                    </p>
                    {suggestions.companies.map((company) => (
                      <button
                        key={`company-${company}`}
                        type="button"
                        role="option"
                        aria-selected={query === company}
                        onClick={() => applySearchSelection(company)}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-body-2-regular text-text-primary transition-colors hover:bg-background-secondary-hover"
                      >
                        <RiBuildingLine className="size-4 shrink-0 text-foreground-icon-secondary" />
                        <span className="truncate capitalize">{company}</span>
                      </button>
                    ))}
                  </div>
                )}

                {suggestions.roles.length > 0 && (
                  <div>
                    <p className="px-2.5 py-1 text-caption-1-semibold text-text-tertiary">
                      Open roles
                    </p>
                    {suggestions.roles.map((role) => (
                      <button
                        key={`role-${role}`}
                        type="button"
                        role="option"
                        aria-selected={query === role}
                        onClick={() => applySearchSelection(role)}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-body-2-regular text-text-primary transition-colors hover:bg-background-secondary-hover"
                      >
                        <RiBriefcaseLine className="size-4 shrink-0 text-foreground-icon-secondary" />
                        <span className="truncate">{role}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <LocationTagSelector
            selectedLocations={selectedLocations}
            onChange={(next) => {
              setSelectedLocations(next);
              setPage(1);
            }}
          />
          <div className="flex items-end gap-2">
            <Button type="submit" className="min-h-11">
              Apply filters
            </Button>
            {(query || selectedTitles.length > 0 || selectedStack.length > 0 || selectedLocations.length > 0 || remoteOverride) && (
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                onClick={() => {
                  setSearch("");
                  setQuery("");
                  setSelectedTitles([]);
                  setSelectedStack([]);
                  setSelectedLocations([]);
                  setRemoteOverride(null);
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </form>

        {prefsLoaded && preferences.targetTitles.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-separator-border pt-3">
            <span className="text-caption-1-semibold text-text-secondary">
              Your selected roles:
            </span>
            <button
              type="button"
              aria-pressed={selectedTitles.length === 0}
              onClick={() => {
                setSelectedTitles([]);
                setPage(1);
              }}
              className={cx(
                "min-h-8 rounded-full border px-3 py-1 text-caption-1-semibold transition-colors",
                selectedTitles.length === 0
                  ? "border-transparent bg-button-primary text-text-white shadow-xs"
                  : "border-border-button-default bg-background-secondary-default text-text-secondary hover:text-text-primary"
              )}
            >
              All roles
            </button>
            {preferences.targetTitles.map((title) => {
              const active = selectedTitles.some((t) => t.toLowerCase() === title.toLowerCase());
              return (
                <button
                  key={title}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleRolePill(title)}
                  className={cx(
                    "min-h-8 rounded-full border px-3 py-1 text-caption-1-semibold transition-colors",
                    active
                      ? "border-transparent bg-button-primary text-text-white shadow-xs"
                      : "border-border-button-default bg-background-secondary-default text-text-secondary hover:text-text-primary"
                  )}
                >
                  {title}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-separator-border pt-3">
          <span className="text-caption-1-semibold text-text-secondary">
            Tech stack:
          </span>
          {POPULAR_TECH_STACK_FILTERS.map((tag) => {
            const active = selectedStack.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => toggleStackPill(tag)}
                className={cx(
                  "min-h-8 rounded-full border px-3 py-1 text-caption-1-semibold transition-colors",
                  active
                    ? "border-transparent bg-button-primary text-text-white shadow-xs"
                    : "border-border-button-default bg-background-secondary-default text-text-secondary hover:text-text-primary"
                )}
              >
                {tag}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-separator-border pt-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <span className="text-caption-1-semibold text-text-secondary shrink-0">Work type:</span>
            <div className="max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <SegmentedControl
                aria-label="Filter by work arrangement"
                selectedKeys={[effectiveArrangement]}
                className="w-full sm:w-auto"
                onSelectionChange={(keys) => {
                  const selected = [...keys][0] as ProfilePreferencesInput["remotePreference"] | undefined;
                  if (selected) {
                    setPage(1);
                    setRemoteOverride(selected);
                  }
                }}
              >
                <SegmentedControlItem id="ANY" className="min-h-9 flex-1 sm:flex-initial">Any</SegmentedControlItem>
                <SegmentedControlItem id="REMOTE_ONLY" className="min-h-9 flex-1 sm:flex-initial">Remote</SegmentedControlItem>
                <SegmentedControlItem id="HYBRID" className="min-h-9 flex-1 sm:flex-initial">Hybrid</SegmentedControlItem>
                <SegmentedControlItem id="ONSITE" className="min-h-9 flex-1 sm:flex-initial">On-site</SegmentedControlItem>
              </SegmentedControl>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <span className="text-caption-1-semibold text-text-secondary shrink-0">Source:</span>
            <div className="max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <SegmentedControl
                aria-label="Filter by job source"
                selectedKeys={[sourceFilter]}
                className="w-full sm:w-auto"
                onSelectionChange={(keys) => {
                  const selected = [...keys][0] as "all" | "ats" | "startup" | "remote" | undefined;
                  if (selected) {
                    setPage(1);
                    setSourceFilter(selected);
                  }
                }}
              >
                <SegmentedControlItem id="all" className="min-h-9 flex-1 sm:flex-initial">All</SegmentedControlItem>
                <SegmentedControlItem id="ats" className="min-h-9 flex-1 sm:flex-initial">
                  <span className="sm:hidden">ATS</span>
                  <span className="hidden sm:inline">Verified ATS</span>
                </SegmentedControlItem>
                <SegmentedControlItem id="startup" className="min-h-9 flex-1 sm:flex-initial">
                  <span className="sm:hidden">Startups</span>
                  <span className="hidden sm:inline">Startup Hiring</span>
                </SegmentedControlItem>
                <SegmentedControlItem id="remote" className="min-h-9 flex-1 sm:flex-initial">
                  <span className="sm:hidden">Remote</span>
                  <span className="hidden sm:inline">Remote Feeds</span>
                </SegmentedControlItem>
              </SegmentedControl>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <span className="text-caption-1-semibold text-text-secondary shrink-0">Sort:</span>
            <div className="max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <SegmentedControl
                aria-label="Sort jobs"
                selectedKeys={[sortBy]}
                className="w-full sm:w-auto"
                onSelectionChange={(keys) => {
                  const selected = [...keys][0] as "recommended" | "recent" | undefined;
                  if (selected) {
                    setSortBy(selected);
                  }
                }}
              >
                <SegmentedControlItem id="recommended" className="min-h-9 flex-1 sm:flex-initial">Recommended</SegmentedControlItem>
                <SegmentedControlItem id="recent" className="min-h-9 flex-1 sm:flex-initial">Most Recent</SegmentedControlItem>
              </SegmentedControl>
            </div>
          </div>

          {prefsLoaded && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption-1-regular text-text-tertiary">
                Saved profile: {ARRANGEMENT_LABELS[preferences.remotePreference]}
              </span>
              {preferences.preferredLocations.map((loc) => (
                <Chip key={loc} variant="caption" color="soft" className="gap-1 pe-1.5">
                  <span>{loc}</span>
                  <button
                    type="button"
                    aria-label={`Remove saved location ${loc}`}
                    onClick={() => void quickRemoveSavedLocation(loc)}
                    className="inline-flex size-4 items-center justify-center rounded-full hover:bg-background-tertiary-default"
                  >
                    <RiCloseLine className="size-3" />
                  </button>
                </Chip>
              ))}
            </div>
          )}
        </div>
      </div>

      {mode === "personalized" && (
        <p className="text-body-2-regular text-text-secondary">
          {feedQuery.data?.usedCatalogFallback
            ? "Showing live ATS listings ranked by your profile skills and target roles while resume vector matching is unavailable or narrowed."
            : "Ranks saved listings by similarity to your primary resume, boosted for selected target roles and seamlessly supplemented from our wider live ATS catalog when searches narrow. Similarity is not a qualification score or hiring probability."}
        </p>
      )}
      {saveError && (
        <p role="alert" className="text-body-2-regular text-text-error-primary">
          {saveError}
        </p>
      )}

      {state.status === "loading" && (
        <div role="status" aria-label="Loading job listings" className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cx(panel, "space-y-4")}>
              <div className="flex items-center justify-between gap-3">
                <Skeleton shape="text" className="h-3.5 w-32" />
                <Skeleton shape="rect" className="h-5 w-16" />
              </div>
              <Skeleton shape="text" className="h-5 w-3/4" />
              <SkeletonText lines={2} />
              <div className="flex gap-2 pt-1">
                <Skeleton shape="rect" className="h-11 w-28" />
                <Skeleton shape="rect" className="h-11 w-36" />
              </div>
            </div>
          ))}
        </div>
      )}

      {state.status === "error" && (
        <div role="alert" className={panel}>
          <p className="text-body-regular text-text-secondary">{state.message}</p>
          <Button variant="secondary" className="mt-4 min-h-11" onClick={refresh}>
            Retry listings
          </Button>
        </div>
      )}

      {state.status === "ready" && (
        <>
          {state.items.length === 0 ? (
            <div className={panel}>
              <h2 className="text-headline-medium">
                {state.personalization === "no_resume"
                  ? "Save a primary resume to rank roles"
                  : state.personalization === "incompatible_resume"
                    ? "Your resume is not ready for similarity ranking"
                    : mode === "personalized"
                      ? "No matches for your current preferences"
                      : "No listings found"}
              </h2>
              <p className="mt-3 text-body-regular text-text-secondary">
                {state.personalization === "no_resume" || state.personalization === "incompatible_resume"
                  ? "Review your master profile or browse recent listings. Ranking requires compatible saved embeddings."
                  : mode === "personalized"
                    ? "Edit your location or work arrangement preferences, try another search, or browse recent listings."
                    : "Try another search or adjust your filters. New opportunities will appear here as they become available."}
              </p>
              {hiddenJobIds.size > 0 && (
                <button
                  type="button"
                  onClick={unhideAllJobs}
                  className="mt-3 w-fit font-semibold text-text-secondary underline outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {hiddenJobIds.size} hidden {hiddenJobIds.size === 1 ? "listing is" : "listings are"} excluded from these results — Show
                </button>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" className="min-h-11" onClick={() => setDrawerOpen(true)}>
                  Edit preferences
                </Button>
                {mode === "personalized" && (
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    onClick={() => {
                      setPage(1);
                      setMode("recent");
                    }}
                  >
                    Browse recent listings
                  </Button>
                )}
                <ButtonLink href="/dashboard/resume" variant="secondary" className="min-h-11">
                  Review profile
                </ButtonLink>
                <Button
                  variant="secondary"
                  leadingIcon={RiAddLine}
                  className="min-h-11"
                  onClick={() => setImportModalOpen(true)}
                >
                  Import external job
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {state.items.map((job) => {
                const freshness = getJobFreshness(job.postedAt);
                const crmStage =
                  crmStageByJobKey.get(`id:${job.id}`) ??
                  crmStageByJobKey.get(
                    `title:${job.company.trim().toLowerCase()}::${job.title.trim().toLowerCase()}`
                  );
                return (
                  <article key={job.id} className={panel}>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <EmployerAvatar company={job.company} logo={job.companyLogo} />
                        <p className="min-w-0 truncate text-body-2-regular text-text-secondary">
                          {job.company} · {job.atsPlatform}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {crmStage && (
                          <Chip
                            variant="caption"
                            color={crmStage === "applied" || crmStage === "offer" ? "lime" : "blue"}
                          >
                            {
                              {
                                saved: "In CRM · Saved",
                                tailored: "In CRM · Tailored",
                                applied: "Applied",
                                interviewing: "Interviewing",
                                offer: "Offer",
                              }[crmStage] ?? `In CRM · ${crmStage}`
                            }
                          </Chip>
                        )}
                        {freshness && (
                          <Chip variant="caption" color={freshness.isHighlight ? "lime" : "soft"}>
                            {freshness.label}
                          </Chip>
                        )}
                        {YC_COMPANIES.has(job.company.trim().toLowerCase()) && (
                          <Chip variant="caption" color="yellow">
                            YC Funded
                          </Chip>
                        )}
                        {RECENTLY_FUNDED_COMPANIES.has(job.company.trim().toLowerCase()) && (
                          <Chip variant="caption" color="blue">
                            Recently Funded
                          </Chip>
                        )}
                        {job.applicationUrl.startsWith("mailto:") && (
                          <Chip variant="caption" color="lime">
                            Direct Contact
                          </Chip>
                        )}
                        {job.sourceName && (
                          <Chip
                            variant="caption"
                            color={
                              job.sourceName.includes("Startup")
                                ? "lime"
                                : job.sourceName === "Remote Worldwide"
                                  ? "blue"
                                  : "soft"
                            }
                          >
                            {job.sourceName}
                          </Chip>
                        )}
                        {(job.atsPlatform === "ASHBY" || job.atsPlatform === "GREENHOUSE" || job.atsPlatform === "LEVER" || job.atsPlatform === "WORKDAY" || job.atsPlatform === "WORKABLE" || job.atsPlatform === "SMARTRECRUITERS" || job.atsPlatform === "RECRUITEE") && !job.sourceName && (
                          <Chip variant="caption" color="soft">
                            Direct ATS
                          </Chip>
                        )}
                      </div>
                    </div>
                    <h2 className="mt-2 min-w-0 break-words [overflow-wrap:anywhere] text-title-3-semibold">
                      <button
                        type="button"
                        onClick={() => setDetailJob(job)}
                        className="w-full break-words [overflow-wrap:anywhere] text-start transition-colors hover:text-text-secondary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                      >
                        {job.title}
                      </button>
                    </h2>
                    {job.companySummary && (
                      <p className="mt-1 min-w-0 line-clamp-2 break-words [overflow-wrap:anywhere] text-body-2-regular text-text-secondary">
                        {job.companySummary}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {job.matchesTargetRole !== undefined && (
                        <Chip variant="caption" color="soft">
                          {job.matchesTargetRole ? "Selected role" : "Beyond selected titles"}
                        </Chip>
                      )}
                      {job.techStack?.map((tag) => (
                        <button
                          key={`${job.id}-${tag}`}
                          type="button"
                          onClick={() => toggleStackPill(tag)}
                          className={cx(
                            "rounded-full border px-2.5 py-0.5 text-caption-1-regular transition-colors",
                            selectedStack.includes(tag)
                              ? "border-transparent bg-button-primary text-text-white shadow-xs"
                              : "border-border-button-default bg-background-secondary-default text-text-secondary hover:text-text-primary"
                          )}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                    <p className="mt-3 min-w-0 break-words [overflow-wrap:anywhere] text-body-regular text-text-secondary">
                      {job.location || "Location not listed"} ·{" "}
                      {
                        {
                          REMOTE_ONLY: "Remote",
                          HYBRID: "Hybrid",
                          ONSITE: "On-site",
                          ANY: "Arrangement not specified",
                        }[job.remoteType]
                      }
                      {(() => {
                        const salary = formatSalaryRange(job.salaryMin, job.salaryMax);
                        return salary ? ` · ${salary}` : "";
                      })()}
                    </p>
                    <CompatibilityRating
                      score={job.semanticSimilarity}
                      label={job.isExternalFeed || job.publicSlug || job.isFallbackCatalog ? "Profile match" : "Resume similarity"}
                      unrankedLabel={job.publicSlug ? "Live catalog match" : "Not ranked"}
                      unrankedExplanation={
                        job.publicSlug
                          ? "Live ATS catalog listing. Save & tailor to score against your primary resume."
                          : "Requires a compatible primary resume embedding to rank similarity."
                      }
                      explanation={
                        job.isExternalFeed || job.publicSlug || job.isFallbackCatalog
                          ? "Estimated match from your primary resume skills, target roles, and work arrangement."
                          : "Vector cosine similarity between your primary resume and this posting, boosted for selected target roles. Not a qualification or hiring probability score."
                      }
                      className="mt-4"
                    />
                    <div className="mt-5 flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        onClick={() => setDetailJob(job)}
                      >
                        Quick view
                      </Button>
                      <Button
                        variant="secondary"
                        leadingIcon={crmStage ? RiBookmarkFill : RiBookmarkLine}
                        className="min-h-11"
                        disabled={Boolean(crmStage) || bookmarkingId === job.id}
                        onClick={() => void bookmarkJob(job)}
                      >
                        {crmStage ? "Saved" : bookmarkingId === job.id ? "Saving…" : "Save"}
                      </Button>
                      <Button
                        iconOnly
                        variant="ghost"
                        leadingIcon={RiEyeOffLine}
                        aria-label={`Hide ${job.title}`}
                        title="Hide / report closed"
                        className="min-h-11 min-w-11"
                        onClick={() => hideJob(job.id)}
                      />
                      <ButtonLink
                        href={job.applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="secondary"
                        className="min-h-11"
                        trailingIcon={RiExternalLinkLine}
                      >
                        {job.applicationUrl.startsWith("mailto:") ? "Email Founder" : applyLinkLabel(job.applicationUrl, "View posting")}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </ButtonLink>
                      {job.publicSlug ? (
                        <Button
                          variant="primary"
                          className="min-h-11"
                          disabled={savingSlug === job.publicSlug}
                          onClick={() => void saveAndTailorJob(job.publicSlug!)}
                        >
                          {savingSlug === job.publicSlug ? "Preparing workspace…" : "Tailor resume"}
                        </Button>
                      ) : job.isExternalFeed ? (
                        <Button
                          variant="primary"
                          className="min-h-11"
                          disabled={savingExternalId === job.id}
                          onClick={() => void saveAndTailorExternalJob(job)}
                        >
                          {savingExternalId === job.id ? "Preparing workspace…" : "Tailor resume"}
                        </Button>
                      ) : (
                        <ButtonLink
                          href={`/dashboard/tailor/${encodeURIComponent(job.id)}`}
                          variant="primary"
                          className="min-h-11"
                        >
                          Tailor resume
                        </ButtonLink>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-body-2-regular text-text-tertiary">
              {state.total.toLocaleString()} listings · Page {page}
              {hiddenJobIds.size > 0 && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={unhideAllJobs}
                    className="font-semibold text-text-secondary underline hover:text-text-primary"
                  >
                    {hiddenJobIds.size} hidden (Show)
                  </button>
                </>
              )}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={page <= 1}
                className="min-h-11"
                onClick={() => {
                  setPage((v) => v - 1);
                }}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={page * 20 >= state.total}
                className="min-h-11"
                onClick={() => {
                  setPage((v) => v + 1);
                }}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}

      <PreferencesDrawer
        isOpen={drawerOpen}
        onOpenChange={setDrawerOpen}
        preferences={preferences}
        onSaved={(updated) => {
          queryClient.setQueryData(["profile", "preferences"], updated);
          setRemoteOverride(null);
          setPage(1);
          void queryClient.invalidateQueries({ queryKey: ["jobs"] });
        }}
      />

      <ImportExternalJobModal
        isOpen={importModalOpen}
        onOpenChange={setImportModalOpen}
      />

      <JobDetailDrawer
        job={detailJob}
        onClose={() => setDetailJob(null)}
        savingJobId={savingSlug ?? savingExternalId}
        onTailorFreehire={(slug) => void saveAndTailorJob(slug)}
        onTailorExternal={(job) => void saveAndTailorExternalJob(job)}
      />

      <Modal isOpen={filtersModalOpen} onOpenChange={setFiltersModalOpen} size="lg">
        {({ close }) => (
          <>
            <ModalHeader
              icon={RiFilter3Line}
              title="All Job Filters"
              description="Narrow results by excluded keywords, job type, experience level, minimum salary, and region."
            />
            <ModalBody className="space-y-5">
              <div>
                <label
                  htmlFor="wf-excluded-keywords"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Excluded keywords (comma-separated)
                </label>
                <Input
                  id="wf-excluded-keywords"
                  placeholder="e.g. Intern, PHP, Clearance"
                  value={excludedKeywords}
                  onChange={(val) => {
                    setPage(1);
                    setExcludedKeywords(val);
                  }}
                />
              </div>

              <div className="space-y-2">
                <p className="text-caption-1-semibold text-text-secondary">Job type</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["ALL", "All types"],
                      ["FULL_TIME", "Full-time"],
                      ["CONTRACT", "Contract"],
                      ["INTERNSHIP", "Internship"],
                    ] as const
                  ).map(([val, label]) => (
                    <Button
                      key={val}
                      variant={jobTypeFilter === val ? "primary" : "secondary"}
                      size="small"
                      className="min-h-11"
                      onClick={() => {
                        setPage(1);
                        setJobTypeFilter(val);
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-caption-1-semibold text-text-secondary">Experience level</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["ALL", "Any level"],
                      ["ENTRY", "Entry / Junior (0–2 yrs)"],
                      ["MID", "Mid-level"],
                      ["SENIOR", "Senior / Staff (5+ yrs)"],
                    ] as const
                  ).map(([val, label]) => (
                    <Button
                      key={val}
                      variant={experienceFilter === val ? "primary" : "secondary"}
                      size="small"
                      className="min-h-11"
                      onClick={() => {
                        setPage(1);
                        setExperienceFilter(val);
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-caption-1-semibold text-text-secondary">Minimum salary (USD)</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    [0, "Any"],
                    [60000, "$60k+"],
                    [100000, "$100k+"],
                    [140000, "$140k+"],
                  ].map(([val, label]) => (
                    <Button
                      key={val}
                      variant={minSalaryFilter === val ? "primary" : "secondary"}
                      size="small"
                      className="min-h-11"
                      onClick={() => {
                        setPage(1);
                        setMinSalaryFilter(Number(val));
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-body-2-regular text-text-primary">
                  <input
                    type="checkbox"
                    checked={africaOnly}
                    onChange={(e) => {
                      setPage(1);
                      setAfricaOnly(e.target.checked);
                    }}
                    className="size-4 rounded border-border-button-default"
                  />
                  <span>Africa-friendly / Global remote roles only</span>
                </label>

                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-body-2-regular text-text-primary">
                  <input
                    type="checkbox"
                    checked={visaOnly}
                    onChange={(e) => {
                      setPage(1);
                      setVisaOnly(e.target.checked);
                    }}
                    className="size-4 rounded border-border-button-default"
                  />
                  <span>Visa sponsorship / relocation mentioned</span>
                </label>
              </div>
            </ModalBody>
            <ModalFooter>
              <Button
                variant="secondary"
                className="min-h-11"
                onClick={() => {
                  setExcludedKeywords("");
                  setJobTypeFilter("ALL");
                  setExperienceFilter("ALL");
                  setMinSalaryFilter(0);
                  setVisaOnly(false);
                  setAfricaOnly(false);
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
              <Button variant="primary" className="min-h-11" onClick={close}>
                Show results
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>
    </div>
  );
}
