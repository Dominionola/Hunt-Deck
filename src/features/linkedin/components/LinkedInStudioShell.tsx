"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  RiArrowLeftLine,
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiAwardLine,
  RiBriefcaseLine,
  RiCheckLine,
  RiCheckboxCircleLine,
  RiCloseLine,
  RiDashboardLine,
  RiFileCopyLine,
  RiFilePdfLine,
  RiGraduationCapLine,
  RiKeyLine,
  RiRefreshLine,
  RiSparklingLine,
  RiText,
  RiUserLine,
} from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { cx } from "@/utils/cx";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Skeleton, SkeletonText } from "@/components/base/skeleton/skeleton";
import { toast } from "@/components/base/toast/toast";
import {
  auditLinkedInProfile,
  FOLD_CHAR_LIMIT,
  type CoreCheck,
  type LinkedInReadinessAudit,
  type RawLinkedInProfile,
} from "@/services/linkedin/profileScorer";
import { alignGoogleXYZ } from "@/services/ai/bulletRewriter";
import type { LinkedInTone } from "@/services/linkedin/headlineAboutGenerator";
import { ScoreRing } from "@/features/linkedin/components/ScoreRing";
import { SkillsEndorsementCard } from "@/features/linkedin/components/SkillsEndorsementCard";
import {
  LinkedInPdfImporterModal,
  type ParsedLinkedInPdfResult,
} from "@/features/linkedin/components/LinkedInPdfImporterModal";

/* ---------- Types ---------- */

type StudioTab =
  | "overview"
  | "headline"
  | "summary"
  | "experience"
  | "education"
  | "other"
  | "keywords"
  | "checklist";

interface ContextApiResponse {
  user: {
    id: string;
    fullName: string;
    email: string;
    linkedinUrl: string | null;
  };
  profile: {
    headline: string | null;
    targetTitles: string[];
    preferredLocations: string[];
    remotePreference: string;
  };
  resume: {
    id: string;
    skills: string[];
    experience: Array<{
      title: string;
      company: string;
      bullets: string[];
      startDate?: string;
      endDate?: string;
    }>;
    summary?: string;
  } | null;
  targetKeywords: Array<{ keyword: string; frequency: number }>;
  keywordSource: "matched_jobs" | "target_titles" | "default";
  totalJobsAnalyzed: number;
}

interface OptimizeApiResponse {
  headlineVariants: Array<{
    id: string;
    headline: string;
    style: string;
    searchRank: number;
    predictedSearchScore: number;
    characterCount: number;
  }>;
  aboutSection: {
    aboutText: string;
    firstFoldSnippet: string;
    wordCount: number;
    characterCount: number;
    tone: string;
    callToAction: string;
  };
  targetKeywords: string[];
}

export interface LinkedInStudioShellProps {
  profile?: RawLinkedInProfile;
}

type ShellStatus = "loading" | "empty" | "error" | "interactive";

function isSafeHttpsUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function buildBaselineProfile(ctx: ContextApiResponse): RawLinkedInProfile {
  return {
    headline: ctx.profile.headline?.trim() || ctx.profile.targetTitles[0] || "",
    about: ctx.resume?.summary?.trim() || "",
    location: ctx.profile.preferredLocations[0] || "",
    customUrl: ctx.user.linkedinUrl ?? undefined,
    openToWork: ctx.profile.remotePreference !== "ONSITE",
    skills: (ctx.resume?.skills ?? []).map((name) => ({ name })),
    experience: (ctx.resume?.experience ?? []).map((exp) => ({
      title: exp.title,
      company: exp.company,
      bullets: exp.bullets,
      startDate: exp.startDate,
      endDate: exp.endDate,
    })),
  };
}

function scoreStatusLabel(scoreTen: number): { label: string; color: ChipColor } {
  if (scoreTen >= 8) return { label: "Perfect", color: "lime" };
  if (scoreTen >= 5) return { label: "Fair", color: "yellow" };
  return { label: "Needs Review", color: "rose" };
}

function CoreChecksList({ checks }: { checks: CoreCheck[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
        Core checks
      </h3>
      <ul className="space-y-2">
        {checks.map((check) => (
          <li
            key={check.id}
            className="flex items-start gap-3 rounded-xl border border-separator-border bg-background-secondary-default p-3"
          >
            {check.passed ? (
              <RiCheckLine
                className="mt-0.5 size-5 shrink-0 text-status-lime-text"
                aria-hidden="true"
              />
            ) : (
              <RiCloseLine
                className="mt-0.5 size-5 shrink-0 text-status-rose-text"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-body-medium text-text-primary">{check.label}</p>
              <p className="text-caption-1-regular text-text-secondary">
                {check.detail}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Main Studio Component ---------- */

export function LinkedInStudioShell({
  profile: initialProfile,
}: LinkedInStudioShellProps) {
  const [status, setStatus] = useState<ShellStatus>("loading");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [activeTab, setActiveTab] = useState<StudioTab>("overview");
  const [activeRoleIdx, setActiveRoleIdx] = useState<number>(0);

  const [baselineProfile, setBaselineProfile] = useState<RawLinkedInProfile>(
    initialProfile ?? {},
  );
  const [liveHeadline, setLiveHeadline] = useState<string>("");
  const [liveAbout, setLiveAbout] = useState<string>("");
  const [manualOverrides, setManualOverrides] = useState<Record<string, boolean>>({});
  const [profileOrigin, setProfileOrigin] = useState<"resume" | "pdf">("resume");

  const [contextMeta, setContextMeta] = useState<{
    fullName: string;
    linkedinUrl: string | null;
    targetRole: string;
    targetKeywords: string[];
    resumeSkills: string[];
    keywordSource: ContextApiResponse["keywordSource"];
    totalJobsAnalyzed: number;
  }>({
    fullName: "",
    linkedinUrl: null,
    targetRole: "",
    targetKeywords: [],
    resumeSkills: [],
    keywordSource: "default",
    totalJobsAnalyzed: 0,
  });

  // Optimization drafts
  const [tone, setTone] = useState<LinkedInTone>("modern_tech");
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [headlineVariants, setHeadlineVariants] = useState<
    OptimizeApiResponse["headlineVariants"]
  >([]);
  const [aboutDraft, setAboutDraft] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);

  const runOptimize = useCallback(
    async (
      profileToOptimize: RawLinkedInProfile,
      activeTone: LinkedInTone,
      targetRole?: string,
    ) => {
      setIsOptimizing(true);
      try {
        const res = await fetch("/api/linkedin/optimize", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tone: activeTone,
            targetRole: targetRole || undefined,
            profile: profileToOptimize,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as OptimizeApiResponse;
        setHeadlineVariants(data.headlineVariants);
        setAboutDraft(data.aboutSection.aboutText);
      } finally {
        setIsOptimizing(false);
      }
    },
    [],
  );

  const loadContext = useCallback(
    async (showLoading = false) => {
      if (showLoading) {
        setStatus("loading");
        setErrorMessage("");
      }
      try {
        const res = await fetch("/api/linkedin/context", {
          credentials: "include",
        });

        if (res.status === 401) {
          setErrorMessage("Please sign in to access your LinkedIn Optimizer.");
          setStatus("error");
          return;
        }
        if (!res.ok) {
          throw new Error(`Context request failed (${res.status})`);
        }

        const ctx = (await res.json()) as ContextApiResponse;
        const hasAnyUserData =
          Boolean(ctx.resume) ||
          Boolean(ctx.profile.headline) ||
          ctx.profile.targetTitles.length > 0;

        if (!hasAnyUserData && !initialProfile) {
          setStatus("empty");
          return;
        }

        const resolved = initialProfile ?? buildBaselineProfile(ctx);
        const keywords = ctx.targetKeywords.map((k) => k.keyword);
        const primaryRole = ctx.profile.targetTitles[0] ?? "";

        setBaselineProfile(resolved);
        setLiveHeadline(resolved.headline ?? "");
        setLiveAbout(resolved.about ?? "");
        setProfileOrigin("resume");
        setContextMeta({
          fullName: ctx.user.fullName,
          linkedinUrl: ctx.user.linkedinUrl,
          targetRole: primaryRole,
          targetKeywords: keywords,
          resumeSkills: ctx.resume?.skills ?? [],
          keywordSource: ctx.keywordSource,
          totalJobsAnalyzed: ctx.totalJobsAnalyzed,
        });
        setStatus("interactive");
        void runOptimize(resolved, "modern_tech", primaryRole);
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Failed to load LinkedIn profile context.",
        );
        setStatus("error");
      }
    },
    [initialProfile, runOptimize],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadContext(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadContext]);

  const handlePdfImported = (result: ParsedLinkedInPdfResult) => {
    const merged: RawLinkedInProfile = {
      ...baselineProfile,
      ...result.profile,
      skills:
        result.profile.skills && result.profile.skills.length > 0
          ? result.profile.skills
          : baselineProfile.skills,
      experience:
        result.profile.experience && result.profile.experience.length > 0
          ? result.profile.experience
          : baselineProfile.experience,
      education:
        result.profile.education && result.profile.education.length > 0
          ? result.profile.education
          : baselineProfile.education,
      projects:
        result.profile.projects && result.profile.projects.length > 0
          ? result.profile.projects
          : baselineProfile.projects,
    };
    setBaselineProfile(merged);
    setLiveHeadline(merged.headline ?? "");
    setLiveAbout(merged.about ?? "");
    setActiveRoleIdx(0);
    setProfileOrigin("pdf");
    if (merged.customUrl) {
      setContextMeta((prev) => ({
        ...prev,
        fullName: result.parsed.name || prev.fullName,
        linkedinUrl: merged.customUrl ?? prev.linkedinUrl,
      }));
    }
    void runOptimize(merged, tone, contextMeta.targetRole);
  };

  // Live audit reflects edits made in the Headline / Summary simulators in real time
  const liveProfile = useMemo<RawLinkedInProfile>(
    () => ({
      ...baselineProfile,
      headline: liveHeadline,
      about: liveAbout,
    }),
    [baselineProfile, liveHeadline, liveAbout],
  );

  const audit: LinkedInReadinessAudit = useMemo(
    () =>
      auditLinkedInProfile(
        liveProfile,
        contextMeta.targetKeywords.length > 0
          ? contextMeta.targetKeywords
          : undefined,
      ),
    [liveProfile, contextMeta.targetKeywords],
  );

  const checklistItems = useMemo(
    () =>
      audit.modChecklist.items.map((item) => ({
        ...item,
        passed:
          item.id in manualOverrides ? manualOverrides[item.id] : item.passed,
      })),
    [audit.modChecklist.items, manualOverrides],
  );
  const checklistPassed = checklistItems.filter((i) => i.passed).length;
  const checklistPct = Math.round((checklistPassed / checklistItems.length) * 100);
  const checklistTier =
    checklistPct >= 80
      ? "Recruiter Ready"
      : checklistPct >= 50
        ? "In Progress"
        : "Needs Rework";

  const handleCopy = (key: string, text: string, label: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${label} copied`, {
      description: "Ready to paste directly into LinkedIn.",
    });
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleToneChange = (nextTone: LinkedInTone) => {
    setTone(nextTone);
    void runOptimize(liveProfile, nextTone, contextMeta.targetRole);
  };

  /* ── Loading State ───────────────────────────────────────────────────── */
  if (status === "loading") {
    return (
      <div
        aria-busy="true"
        className="grid gap-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 lg:grid-cols-[260px_1fr]"
      >
        <div className="space-y-3 rounded-2xl bg-background-secondary-default p-4">
          <Skeleton className="mx-auto size-24" shape="circle" />
          <SkeletonText lines={6} />
        </div>
        <div className="space-y-4 min-w-0">
          <Skeleton className="h-8 w-64 max-w-full" />
          <SkeletonText lines={5} />
        </div>
      </div>
    );
  }

  /* ── Empty State ─────────────────────────────────────────────────────── */
  if (status === "empty") {
    return (
      <>
        <div className="mx-auto max-w-xl rounded-3xl border border-separator-border bg-background-primary-default p-8 text-center shadow-xs">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-background-secondary-default text-foreground-icon-secondary">
            <RiSparklingLine className="size-6" aria-hidden="true" />
          </div>
          <h2 className="text-title-2-medium text-text-primary">
            Upload your LinkedIn PDF or Resume to begin
          </h2>
          <p className="mt-2 text-body-regular text-text-secondary">
            Export your LinkedIn profile via{" "}
            <strong>More / Resources → Save to PDF</strong> to get your
            section-by-section score out of 100.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Button
              variant="primary"
              className="min-h-11"
              leadingIcon={RiFilePdfLine}
              onClick={() => setPdfModalOpen(true)}
            >
              Import LinkedIn PDF
            </Button>
            <ButtonLink
              href="/dashboard/resume"
              variant="secondary"
              className="min-h-11"
            >
              Manage Master Resume
            </ButtonLink>
          </div>
        </div>
        <LinkedInPdfImporterModal
          isOpen={pdfModalOpen}
          onOpenChange={setPdfModalOpen}
          onProfileImported={(res) => {
            handlePdfImported(res);
            setStatus("interactive");
          }}
        />
      </>
    );
  }

  /* ── Error State ─────────────────────────────────────────────────────── */
  if (status === "error") {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-border-error-default bg-background-primary-default p-8 text-center shadow-xs">
        <h2 className="text-title-2-medium text-text-primary">
          Unable to load LinkedIn Review
        </h2>
        <p className="mt-2 text-body-regular text-text-secondary">
          {errorMessage || "Something went wrong while loading your context."}
        </p>
        <div className="mt-6 flex justify-center">
          <Button
            variant="primary"
            className="min-h-11"
            leadingIcon={RiRefreshLine}
            onClick={() => void loadContext(true)}
          >
            Retry
          </Button>
        </div>
      </div>
    );
  }

  /* ── Interactive Resume-Worded-Style Studio ──────────────────────────── */
  const { sectionScores, coreChecks, experienceRoles } = audit;
  const safeRoleIndex =
    experienceRoles.length > 0
      ? Math.min(activeRoleIdx, experienceRoles.length - 1)
      : 0;
  const activeRole = experienceRoles[safeRoleIndex];

  const navItems: Array<{
    id: StudioTab;
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
    badge?: string;
    badgeColor?: ChipColor;
  }> = [
    { id: "overview", label: "Overview", icon: RiDashboardLine },
    {
      id: "headline",
      label: "Headline",
      icon: RiText,
      badge: `${sectionScores.headline}/10`,
      badgeColor: scoreStatusLabel(sectionScores.headline).color,
    },
    {
      id: "summary",
      label: "Summary",
      icon: RiUserLine,
      badge: `${sectionScores.summary}/10`,
      badgeColor: scoreStatusLabel(sectionScores.summary).color,
    },
    {
      id: "experience",
      label: "Experience",
      icon: RiBriefcaseLine,
      badge: `${sectionScores.experience}/10`,
      badgeColor: scoreStatusLabel(sectionScores.experience).color,
    },
    {
      id: "education",
      label: "Education",
      icon: RiGraduationCapLine,
      badge: `${sectionScores.education}/10`,
      badgeColor: scoreStatusLabel(sectionScores.education).color,
    },
    {
      id: "other",
      label: "Other",
      icon: RiAwardLine,
      badge: `${sectionScores.other}/10`,
      badgeColor: scoreStatusLabel(sectionScores.other).color,
    },
    { id: "keywords", label: "Keywords & Skills", icon: RiKeyLine },
    {
      id: "checklist",
      label: "Recruiter Checklist",
      icon: RiCheckboxCircleLine,
      badge: `${checklistPct}%`,
      badgeColor:
        checklistPct >= 80 ? "lime" : checklistPct >= 50 ? "yellow" : "rose",
    },
  ];

  const failingSections = (
    [
      { tab: "headline" as const, title: "Headline", score: sectionScores.headline },
      { tab: "summary" as const, title: "Summary / About", score: sectionScores.summary },
      { tab: "experience" as const, title: "Work Experience", score: sectionScores.experience },
      { tab: "education" as const, title: "Education", score: sectionScores.education },
      { tab: "other" as const, title: "Other Signals", score: sectionScores.other },
    ] as const
  )
    .filter((s) => s.score < 8)
    .sort((a, b) => a.score - b.score);

  const initials = (contextMeta.fullName || "Your Name")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[270px_1fr]">
      {/* ── Left Fixed Navigation Rail (Resume Worded results.php pattern) ── */}
      <aside className="min-w-0 space-y-5 rounded-3xl border border-separator-border bg-background-primary-default p-4 sm:p-5 shadow-xs lg:sticky lg:top-6">
        <div className="flex flex-col items-center gap-2 border-b border-separator-border pb-5 text-center">
          <p className="text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
            LinkedIn Review
          </p>
          <ScoreRing value={audit.overallScore} max={100} label="Overall" size="lg" />
          <p className="text-caption-1-regular text-text-secondary">
            {profileOrigin === "pdf" ? "From LinkedIn PDF" : "From Master Resume"} ·{" "}
            Aim for <strong>90+</strong>
          </p>
          <Button
            variant="primary"
            className="mt-1 min-h-11 w-full"
            leadingIcon={RiFilePdfLine}
            onClick={() => setPdfModalOpen(true)}
          >
            Re-score LinkedIn PDF
          </Button>
          {isSafeHttpsUrl(contextMeta.linkedinUrl) && (
            <a
              href={contextMeta.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 text-caption-1-semibold text-accent-600 hover:underline"
            >
              <span>Edit on LinkedIn</span>
              <RiArrowRightUpLine className="size-4" aria-hidden="true" />
            </a>
          )}
        </div>

        <nav aria-label="LinkedIn review sections" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? "page" : undefined}
                className={cx(
                  "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-body-2-medium transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                  isActive
                    ? "bg-background-secondary-default text-text-primary shadow-xs"
                    : "text-text-secondary hover:bg-background-secondary-default/60 hover:text-text-primary",
                )}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <Chip variant="caption" color={item.badgeColor ?? "soft"}>
                    {item.badge}
                  </Chip>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* ── Right Main Report Pane ────────────────────────────────────────── */}
      <div className="min-w-0 space-y-6">
        {/* 1. OVERVIEW TAB */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            <div className="grid gap-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs md:grid-cols-2 sm:p-8">
              <div className="flex flex-col items-start gap-4">
                <span className="text-caption-1-semibold uppercase text-text-tertiary">
                  Overall Score
                </span>
                <div className="flex items-center gap-5">
                  <ScoreRing
                    value={audit.overallScore}
                    max={100}
                    label="/100"
                    size="lg"
                  />
                  <div className="space-y-1">
                    <p className="text-title-2-medium text-text-primary">
                      {audit.overallScore >= 85
                        ? "Strong recruiter visibility"
                        : audit.overallScore >= 60
                          ? "Room to improve"
                          : "Needs rework"}
                    </p>
                    <p className="text-body-2-regular text-text-secondary">
                      Your score is out of 100. Aim for a score of 90+.
                    </p>
                  </div>
                </div>
                <p className="text-body-2-regular text-text-secondary">
                  {audit.summary}
                </p>
              </div>

              <div className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                <p className="text-caption-1-semibold uppercase text-text-tertiary">
                  Steps to improve your score
                </p>
                {failingSections.length > 0 ? (
                  <ul className="space-y-2.5">
                    {failingSections.map((sec) => (
                      <li
                        key={sec.tab}
                        className="flex items-center justify-between gap-3 rounded-xl bg-background-primary-default p-3"
                      >
                        <div>
                          <p className="text-body-medium text-text-primary">
                            {sec.title}
                          </p>
                          <p className="text-caption-1-regular text-text-secondary">
                            Currently {sec.score}/10
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          className="min-h-11"
                          trailingIcon={RiArrowRightLine}
                          onClick={() => setActiveTab(sec.tab)}
                        >
                          Fix
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-body-2-regular text-text-secondary">
                    All 5 sections are scoring 8/10 or higher. Review the
                    Recruiter Checklist to confirm off-PDF activity signals.
                  </p>
                )}
              </div>
            </div>

            {/* 5-Section Breakdown Cards */}
            <div className="rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs sm:p-8">
              <h2 className="mb-4 text-title-2-medium text-text-primary">
                Section Breakdown
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {(
                  [
                    { tab: "headline" as const, label: "Headline", score: sectionScores.headline },
                    { tab: "summary" as const, label: "Summary", score: sectionScores.summary },
                    { tab: "experience" as const, label: "Experience", score: sectionScores.experience },
                    { tab: "education" as const, label: "Education", score: sectionScores.education },
                    { tab: "other" as const, label: "Other", score: sectionScores.other },
                  ] as const
                ).map((sec) => {
                  const statusInfo = scoreStatusLabel(sec.score);
                  return (
                    <button
                      key={sec.tab}
                      type="button"
                      onClick={() => setActiveTab(sec.tab)}
                      className="flex min-h-28 flex-col items-center justify-between rounded-2xl border border-separator-border bg-background-secondary-default p-4 text-center transition-colors hover:border-border-button-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    >
                      <span className="text-caption-1-semibold uppercase text-text-tertiary">
                        {sec.label}
                      </span>
                      <span className="text-title-1-medium text-text-primary">
                        {sec.score}/10
                      </span>
                      <Chip variant="caption" color={statusInfo.color}>
                        {statusInfo.label}
                      </Chip>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 2. HEADLINE TAB (2-col: Checks + Variants Left | Interactive Preview Right) */}
        {activeTab === "headline" && (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <div className="space-y-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <div className="flex items-center gap-4">
                <ScoreRing value={sectionScores.headline} max={10} label="/10" />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-title-2-medium text-text-primary">
                      Headline
                    </h2>
                    <Chip
                      variant="caption"
                      color={scoreStatusLabel(sectionScores.headline).color}
                    >
                      {scoreStatusLabel(sectionScores.headline).label}
                    </Chip>
                  </div>
                  <p className="text-body-2-regular text-text-secondary">
                    {audit.dimensions.headline.findings[0] ??
                      audit.dimensions.headline.recommendations[0]}
                  </p>
                </div>
              </div>

              <CoreChecksList checks={coreChecks.headline} />

              <div className="space-y-3 border-t border-separator-border pt-4">
                <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                  Suggested Headline Variants
                </h3>
                {headlineVariants.map((variant) => (
                  <div
                    key={variant.id}
                    className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-caption-1-semibold text-text-tertiary">
                      <span>Rank #{variant.searchRank}</span>
                      <span>{variant.characterCount}/220 chars</span>
                    </div>
                    <p className="text-body-medium text-text-primary">
                      {variant.headline}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        variant="primary"
                        size="small"
                        className="min-h-11"
                        onClick={() => setLiveHeadline(variant.headline)}
                      >
                        Test in Preview
                      </Button>
                      <Button
                        variant="secondary"
                        size="small"
                        className="min-h-11"
                        leadingIcon={
                          copiedKey === variant.id ? RiCheckLine : RiFileCopyLine
                        }
                        onClick={() =>
                          handleCopy(variant.id, variant.headline, "Headline")
                        }
                      >
                        {copiedKey === variant.id ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Sticky Interactive Headline Preview */}
            <div className="space-y-4 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs xl:sticky xl:top-6">
              <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                How your headline looks in recruiter search
              </h3>
              <div>
                <label
                  htmlFor="rw-live-headline"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Edit headline to test live score ({liveHeadline.length}/220)
                </label>
                <input
                  id="rw-live-headline"
                  type="text"
                  maxLength={220}
                  value={liveHeadline}
                  onChange={(e) => setLiveHeadline(e.target.value)}
                  placeholder="Role | Core Stack | Impact or Remote Preference"
                  className="min-h-11 w-full rounded-xl border border-border-button-default bg-background-full px-3.5 py-2 text-body-regular text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                />
              </div>

              <article className="rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                <div className="flex items-start gap-3.5">
                  <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-button-primary font-bold text-text-white">
                    {initials || "HD"}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-body-medium font-semibold text-text-primary">
                        {contextMeta.fullName || "Your Name"}
                      </span>
                      {liveProfile.openToWork && (
                        <Chip variant="caption" color="lime">
                          Open to Work
                        </Chip>
                      )}
                    </div>
                    <p className="text-body-2-regular text-text-primary">
                      {liveHeadline || "No headline yet"}
                    </p>
                    <p className="text-caption-1-regular text-text-tertiary">
                      {liveProfile.location || "Location not set"} · 500+ connections
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </div>
        )}

        {/* 3. SUMMARY TAB (2-col: Checks + Tone Draft Left | Live About Preview Right) */}
        {activeTab === "summary" && (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <div className="space-y-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <div className="flex items-center gap-4">
                <ScoreRing value={sectionScores.summary} max={10} label="/10" />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-title-2-medium text-text-primary">
                      Summary / About
                    </h2>
                    <Chip
                      variant="caption"
                      color={scoreStatusLabel(sectionScores.summary).color}
                    >
                      {scoreStatusLabel(sectionScores.summary).label}
                    </Chip>
                  </div>
                  <p className="text-body-2-regular text-text-secondary">
                    {audit.dimensions.about.recommendations[0] ??
                      audit.dimensions.about.findings[0]}
                  </p>
                </div>
              </div>

              <CoreChecksList checks={coreChecks.summary} />

              <div className="space-y-3 border-t border-separator-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                    Generated Value-First About
                  </h3>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ["modern_tech", "Modern Tech"],
                        ["executive", "Executive"],
                        ["warm", "Warm"],
                        ["roaster", "Roaster"],
                      ] as const
                    ).map(([tKey, tLabel]) => (
                      <Button
                        key={tKey}
                        variant={tone === tKey ? "primary" : "secondary"}
                        size="small"
                        className="min-h-11"
                        onClick={() => handleToneChange(tKey)}
                      >
                        {tLabel}
                      </Button>
                    ))}
                  </div>
                </div>

                {isOptimizing && (
                  <AgentThinking
                    variant="infinity"
                    tone="accent"
                    label="Generating grounded LinkedIn narrative"
                  />
                )}

                <div
                  className={cx(
                    "whitespace-pre-wrap rounded-2xl border border-separator-border bg-background-secondary-default p-4 text-body-2-regular text-text-primary",
                    isOptimizing && "opacity-70",
                  )}
                >
                  {aboutDraft || "Generating tailored About narrative…"}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    className="min-h-11"
                    onClick={() => setLiveAbout(aboutDraft)}
                  >
                    Apply to Preview
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    leadingIcon={
                      copiedKey === "about" ? RiCheckLine : RiFileCopyLine
                    }
                    onClick={() => handleCopy("about", liveAbout || aboutDraft, "About section")}
                  >
                    {copiedKey === "about" ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>
            </div>

            {/* Sticky Live About Editor + 265-Char Fold Simulation */}
            <div className="space-y-4 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs xl:sticky xl:top-6">
              <div className="flex items-center justify-between">
                <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                  Your Summary &amp; 265-char fold preview
                </h3>
                <Chip variant="caption" color={audit.fold.hookPresent ? "lime" : "yellow"}>
                  {liveAbout.length}/{FOLD_CHAR_LIMIT} fold
                </Chip>
              </div>

              <textarea
                rows={8}
                value={liveAbout}
                onChange={(e) => setLiveAbout(e.target.value)}
                placeholder="Paste or edit your LinkedIn About summary to test score live..."
                className="w-full rounded-xl border border-border-button-default bg-background-full p-3.5 text-body-regular text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              />

              <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-4">
                <p className="mb-1 text-caption-1-semibold uppercase text-text-tertiary">
                  Visible before &ldquo;…see more&rdquo;
                </p>
                <p className="text-body-2-regular text-text-primary">
                  {liveAbout
                    ? liveAbout.slice(0, FOLD_CHAR_LIMIT) +
                      (liveAbout.length > FOLD_CHAR_LIMIT ? "…" : "")
                    : "No About summary yet."}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 4. EXPERIENCE TAB (Per-Role Navigator + Job Score /10) */}
        {activeTab === "experience" && (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <div className="space-y-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <div className="flex items-center gap-4">
                <ScoreRing value={sectionScores.experience} max={10} label="/10" />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-title-2-medium text-text-primary">
                      Work Experience
                    </h2>
                    <Chip
                      variant="caption"
                      color={scoreStatusLabel(sectionScores.experience).color}
                    >
                      {scoreStatusLabel(sectionScores.experience).label}
                    </Chip>
                  </div>
                  <p className="text-body-2-regular text-text-secondary">
                    Average score across {experienceRoles.length} detected{" "}
                    {experienceRoles.length === 1 ? "role" : "roles"}.
                  </p>
                </div>
              </div>

              {activeRole ? (
                <>
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
                    <Button
                      variant="secondary"
                      size="small"
                      className="min-h-11"
                      leadingIcon={RiArrowLeftLine}
                      disabled={safeRoleIndex === 0}
                      onClick={() => setActiveRoleIdx((i) => Math.max(0, i - 1))}
                    >
                      Previous Job
                    </Button>
                    <div className="text-center">
                      <p className="text-caption-1-semibold uppercase text-text-tertiary">
                        Role {safeRoleIndex + 1} of {experienceRoles.length}
                      </p>
                      <p className="text-body-medium font-bold text-text-primary">
                        Job Score: {activeRole.jobScore}/10
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="small"
                      className="min-h-11"
                      trailingIcon={RiArrowRightLine}
                      disabled={safeRoleIndex >= experienceRoles.length - 1}
                      onClick={() =>
                        setActiveRoleIdx((i) =>
                          Math.min(experienceRoles.length - 1, i + 1),
                        )
                      }
                    >
                      Next Job
                    </Button>
                  </div>

                  <CoreChecksList checks={activeRole.checks} />

                  {activeRole.bullets.length > 0 && (
                    <div className="space-y-3 border-t border-separator-border pt-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                          XYZ Bullet Suggestions (Anti-Hallucination)
                        </h3>
                        <Button
                          variant="secondary"
                          size="small"
                          className="min-h-11"
                          leadingIcon={
                            copiedKey === `role_${activeRole.index}`
                              ? RiCheckLine
                              : RiFileCopyLine
                          }
                          onClick={() => {
                            const rewritten = activeRole.bullets
                              .map((b) => `• ${alignGoogleXYZ(b).xyzText}`)
                              .join("\n");
                            handleCopy(
                              `role_${activeRole.index}`,
                              rewritten,
                              "Role bullets",
                            );
                          }}
                        >
                          {copiedKey === `role_${activeRole.index}`
                            ? "Copied"
                            : "Copy Rewrites"}
                        </Button>
                      </div>
                      <ul className="space-y-2">
                        {activeRole.bullets.map((bullet, idx) => {
                          const xyz = alignGoogleXYZ(bullet);
                          return (
                            <li
                              key={idx}
                              className="rounded-xl border border-separator-border bg-background-secondary-default p-3 text-body-2-regular text-text-primary"
                            >
                              {xyz.xyzText}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-body-regular text-text-secondary">
                  No work experience entries detected. Import your LinkedIn PDF
                  or add roles in your Master Resume.
                </p>
              )}
            </div>

            {/* Sticky Role Card Preview */}
            <div className="space-y-4 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs xl:sticky xl:top-6">
              <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                Extracted Role {experienceRoles.length > 0 ? `${safeRoleIndex + 1} of ${experienceRoles.length}` : ""}
              </h3>
              {activeRole ? (
                <div className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-5">
                  <div>
                    <h4 className="text-title-3-semibold text-text-primary">
                      {activeRole.title}
                    </h4>
                    <p className="text-body-2-medium text-text-secondary">
                      {activeRole.company}
                      {activeRole.startDate &&
                        ` · ${activeRole.startDate} – ${activeRole.endDate ?? "Present"}`}
                    </p>
                  </div>
                  {activeRole.bullets.length > 0 ? (
                    <ul className="list-disc space-y-1.5 ps-5 text-body-2-regular text-text-primary">
                      {activeRole.bullets.map((bullet, idx) => (
                        <li key={idx}>{bullet}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-body-2-regular text-status-rose-text">
                      No bullets or description detected for this role. Add 3–5
                      quantified achievements on LinkedIn.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-body-2-regular text-text-secondary">
                  Nothing to preview yet.
                </p>
              )}
            </div>
          </div>
        )}

        {/* 5. EDUCATION TAB */}
        {activeTab === "education" && (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <div className="space-y-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <div className="flex items-center gap-4">
                <ScoreRing value={sectionScores.education} max={10} label="/10" />
                <div>
                  <h2 className="text-title-2-medium text-text-primary">
                    Education
                  </h2>
                  <p className="text-body-2-regular text-text-secondary">
                    Listing degree, field of study, and dates helps alumni and
                    recruiter filters find your profile.
                  </p>
                </div>
              </div>
              <CoreChecksList checks={coreChecks.education} />
            </div>

            <div className="space-y-3 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                Detected Education
              </h3>
              {(liveProfile.education ?? []).length > 0 ? (
                (liveProfile.education ?? []).map((edu, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-separator-border bg-background-secondary-default p-4"
                  >
                    <p className="text-body-medium text-text-primary">
                      {edu.school}
                    </p>
                    {(edu.degree || edu.fieldOfStudy) && (
                      <p className="text-body-2-regular text-text-secondary">
                        {[edu.degree, edu.fieldOfStudy].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-body-2-regular text-text-secondary">
                  No education entries detected in your profile.
                </p>
              )}
            </div>
          </div>
        )}

        {/* 6. OTHER TAB */}
        {activeTab === "other" && (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <div className="space-y-6 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <div className="flex items-center gap-4">
                <ScoreRing value={sectionScores.other} max={10} label="/10" />
                <div>
                  <h2 className="text-title-2-medium text-text-primary">
                    Other Profile Signals
                  </h2>
                  <p className="text-body-2-regular text-text-secondary">
                    Custom URL, certifications, projects, and location signals.
                  </p>
                </div>
              </div>
              <CoreChecksList checks={coreChecks.other} />
              <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3 text-caption-1-regular text-text-secondary">
                <strong>Profile photo note:</strong> LinkedIn does not include
                your profile photo in &ldquo;Save to PDF&rdquo; exports, so we
                cannot verify it automatically.
              </div>
            </div>

            <div className="space-y-4 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <h3 className="text-caption-1-semibold uppercase text-text-tertiary">
                Detected Projects &amp; Certifications
              </h3>
              <div className="space-y-2">
                <p className="text-body-medium text-text-primary">
                  Projects ({liveProfile.projects?.length ?? 0})
                </p>
                {(liveProfile.projects ?? []).length > 0 ? (
                  (liveProfile.projects ?? []).map((proj, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
                    >
                      <p className="text-body-2-medium text-text-primary">
                        {proj.name}
                      </p>
                      {proj.description && (
                        <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                          {proj.description}
                        </p>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-body-2-regular text-text-secondary">
                    No Projects section detected.
                  </p>
                )}
              </div>

              <div className="space-y-2 border-t border-separator-border pt-4">
                <p className="text-body-medium text-text-primary">
                  Certifications ({liveProfile.certifications?.length ?? 0})
                </p>
                {(liveProfile.certifications ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(liveProfile.certifications ?? []).map((cert, idx) => (
                      <Chip key={idx} variant="caption" color="soft">
                        {cert.name}
                      </Chip>
                    ))}
                  </div>
                ) : (
                  <p className="text-body-2-regular text-text-secondary">
                    No Certifications detected.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 7. KEYWORDS & SKILLS TAB */}
        {activeTab === "keywords" && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs">
              <h2 className="text-title-2-medium text-text-primary">
                Target Keywords from{" "}
                {contextMeta.keywordSource === "matched_jobs"
                  ? `${contextMeta.totalJobsAnalyzed} Matched Jobs`
                  : "Target Roles"}
              </h2>
              <p className="mt-1 text-body-2-regular text-text-secondary">
                Include these terms naturally across your Headline, About, and
                Experience sections to rank higher in LinkedIn Recruiter search.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {audit.targetKeywords.map((kw) => {
                  const inProfile =
                    liveHeadline.toLowerCase().includes(kw.toLowerCase()) ||
                    liveAbout.toLowerCase().includes(kw.toLowerCase()) ||
                    (liveProfile.skills ?? []).some(
                      (s) => s.name.toLowerCase() === kw.toLowerCase(),
                    );
                  return (
                    <Chip
                      key={kw}
                      variant="caption"
                      color={inProfile ? "lime" : "yellow"}
                    >
                      {inProfile ? "✓ " : "+ "}
                      {kw}
                    </Chip>
                  );
                })}
              </div>
            </div>

            <SkillsEndorsementCard
              profile={liveProfile}
              resumeSkills={contextMeta.resumeSkills}
            />
          </div>
        )}

        {/* 8. RECRUITER / MOD CHECKLIST TAB */}
        {activeTab === "checklist" && (
          <div className="space-y-4 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-xs sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-title-2-medium text-text-primary">
                  Recruiter Readiness Checklist
                </h2>
                <p className="mt-1 text-body-2-regular text-text-secondary">
                  Auto-verified from your profile/PDF where possible; toggle
                  off-PDF items (Featured, Endorsements) manually.
                </p>
              </div>
              <Chip
                variant="bold"
                color={
                  checklistTier === "Recruiter Ready"
                    ? "lime"
                    : checklistTier === "In Progress"
                      ? "yellow"
                      : "rose"
                }
              >
                {checklistTier} ({checklistPct}%)
              </Chip>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {checklistItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setManualOverrides((prev) => ({
                      ...prev,
                      [item.id]: !item.passed,
                    }))
                  }
                  className={cx(
                    "flex min-h-11 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-start text-body-2-regular transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                    item.passed
                      ? "border-separator-border bg-background-secondary-default text-text-primary"
                      : "border-border-button-default bg-background-primary-default text-text-secondary",
                  )}
                >
                  {item.passed ? (
                    <RiCheckLine
                      className="size-4 shrink-0 text-status-lime-text"
                      aria-hidden="true"
                    />
                  ) : (
                    <RiCloseLine
                      className="size-4 shrink-0 text-status-rose-text"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex-1">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* LinkedIn PDF Importer Modal */}
      <LinkedInPdfImporterModal
        isOpen={pdfModalOpen}
        onOpenChange={setPdfModalOpen}
        onProfileImported={handlePdfImported}
      />
    </div>
  );
}
