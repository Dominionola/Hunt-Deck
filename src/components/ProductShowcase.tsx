"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Focusable } from "react-aria-components";
import {
  RiArrowRightLine,
  RiAwardLine,
  RiBookmarkFill,
  RiBookmarkLine,
  RiBriefcaseLine,
  RiChatCheckLine,
  RiCheckLine,
  RiDashboardLine,
  RiFilePdf2Line,
  RiFileTextLine,
  RiGitBranchLine,
  RiKanbanView,
  RiMailLine,
  RiNotification3Line,
  RiSearchLine,
  RiSendPlaneLine,
  RiShieldCheckLine,
  RiSparklingLine,
  RiTimeLine,
  RiUserLine,
  type RemixiconComponentType,
} from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Avatar } from "@/components/base/avatar/avatar";
import { Chip } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { FileUpload, formatFileSize } from "@/components/base/file-upload/file-upload";
import { Kbd } from "@/components/base/kbd/kbd";
import { Meter } from "@/components/base/meter/meter";
import { ProgressBar } from "@/components/base/progress/progress";
import { SearchField } from "@/components/base/search-field/search-field";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { Tab, TabList, TabPanel, Tabs } from "@/components/base/tabs/tabs";
import { toast } from "@/components/base/toast/toast";
import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import { StatCards, type Stat } from "@/components/application/dashboard/stat-cards";
import {
  SubmissionActivityChart,
  type SubmissionWeekPoint,
} from "@/components/application/dashboard/submission-activity-chart";
import { ScoreRing } from "@/features/linkedin/components/ScoreRing";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cx } from "@/utils/cx";

type PreviewTabId = "mission" | "jobs" | "tailor" | "pipeline" | "linkedin" | "profile";

interface PreviewJob {
  id: string;
  company: string;
  monogram: string;
  atsPlatform: string;
  title: string;
  location: string;
  arrangement: string;
  salary: string;
  freshness: string;
  freshnessHighlight: boolean;
  score: number;
  stack: string[];
  mustHave: string[];
  missingSkill: string;
  factors: Array<{ label: string; value: number; weight: string }>;
  originalBullet: string;
  tailoredBullet: string;
}

const PREVIEW_JOBS: PreviewJob[] = [
  {
    id: "stripe",
    company: "Stripe",
    monogram: "ST",
    atsPlatform: "GREENHOUSE",
    title: "Staff Product Engineer",
    location: "Remote · US & EU",
    arrangement: "Remote",
    salary: "$185k – $215k",
    freshness: "New · 4h ago",
    freshnessHighlight: true,
    score: 94,
    stack: ["TypeScript", "React", "Distributed Systems"],
    mustHave: ["TypeScript", "React", "API Design"],
    missingSkill: "Payments Ledger",
    factors: [
      { label: "Skill overlap", value: 96, weight: "40%" },
      { label: "Semantic fit", value: 93, weight: "30%" },
      { label: "Role alignment", value: 95, weight: "20%" },
      { label: "Constraints", value: 90, weight: "10%" },
    ],
    originalBullet: "Built internal billing dashboard and improved page load performance for enterprise teams.",
    tailoredBullet: "Architected high-throughput billing workflows in TypeScript/React, cutting p95 dashboard latency by 38% across 12k+ enterprise accounts.",
  },
  {
    id: "linear",
    company: "Linear",
    monogram: "LN",
    atsPlatform: "ASHBY",
    title: "Senior Frontend Engineer",
    location: "Remote · Global",
    arrangement: "Remote",
    salary: "$170k – $195k",
    freshness: "New · 1d ago",
    freshnessHighlight: true,
    score: 91,
    stack: ["TypeScript", "React", "Design Systems"],
    mustHave: ["TypeScript", "React", "Design Systems"],
    missingSkill: "Local-First Sync",
    factors: [
      { label: "Skill overlap", value: 94, weight: "40%" },
      { label: "Semantic fit", value: 90, weight: "30%" },
      { label: "Role alignment", value: 92, weight: "20%" },
      { label: "Constraints", value: 86, weight: "10%" },
    ],
    originalBullet: "Maintained UI component library and keyboard shortcuts across core application views.",
    tailoredBullet: "Engineered accessible Design Systems primitives and keyboard-first command workflows, reducing UI defect regressions by 44%.",
  },
  {
    id: "vercel",
    company: "Vercel",
    monogram: "VC",
    atsPlatform: "GREENHOUSE",
    title: "Design Systems Engineer",
    location: "Hybrid · San Francisco",
    arrangement: "Hybrid",
    salary: "$165k – $190k",
    freshness: "3d ago",
    freshnessHighlight: false,
    score: 88,
    stack: ["TypeScript", "Next.js", "Design Systems"],
    mustHave: ["Next.js", "Design Systems", "Accessibility"],
    missingSkill: "Edge Caching",
    factors: [
      { label: "Skill overlap", value: 91, weight: "40%" },
      { label: "Semantic fit", value: 87, weight: "30%" },
      { label: "Role alignment", value: 89, weight: "20%" },
      { label: "Constraints", value: 82, weight: "10%" },
    ],
    originalBullet: "Created reusable Next.js components and collaborated closely with product designers.",
    tailoredBullet: "Built WCAG-compliant Next.js component tokens and interactive preview sandboxes adopted across 6 product teams.",
  },
  {
    id: "posthog",
    company: "PostHog",
    monogram: "PH",
    atsPlatform: "ASHBY",
    title: "Product Engineer",
    location: "Remote · EU / Americas",
    arrangement: "Remote",
    salary: "$155k – $185k",
    freshness: "2d ago",
    freshnessHighlight: false,
    score: 86,
    stack: ["TypeScript", "React", "Analytics"],
    mustHave: ["TypeScript", "Product Analytics", "React"],
    missingSkill: "ClickHouse",
    factors: [
      { label: "Skill overlap", value: 88, weight: "40%" },
      { label: "Semantic fit", value: 85, weight: "30%" },
      { label: "Role alignment", value: 88, weight: "20%" },
      { label: "Constraints", value: 82, weight: "10%" },
    ],
    originalBullet: "Implemented telemetry dashboards and customer usage charts for SaaS onboarding.",
    tailoredBullet: "Shipped self-serve product analytics funnels and cohort visualizations driving a 22% lift in week-one activation.",
  },
];

type PreviewStage = "saved" | "applied" | "interviewing" | "offer";

interface PreviewPipelineItem {
  id: string;
  company: string;
  monogram: string;
  role: string;
  arrangement: string;
  salary: string;
  stage: PreviewStage;
  followUp?: string;
}

const INITIAL_PIPELINE: PreviewPipelineItem[] = [
  { id: "p1", company: "PostHog", monogram: "PH", role: "Product Engineer", arrangement: "Remote", salary: "$155k–$185k", stage: "saved" },
  { id: "p2", company: "Vercel", monogram: "VC", role: "Design Systems Engineer", arrangement: "Hybrid", salary: "$165k–$190k", stage: "applied", followUp: "Follow-up in 2 days" },
  { id: "p3", company: "Linear", monogram: "LN", role: "Senior Frontend Engineer", arrangement: "Remote", salary: "$170k–$195k", stage: "applied", followUp: "Follow-up tomorrow" },
  { id: "p4", company: "Stripe", monogram: "ST", role: "Staff Product Engineer", arrangement: "Remote", salary: "$185k–$215k", stage: "interviewing", followUp: "Tech loop Thu 10:30 UTC" },
  { id: "p5", company: "Resend", monogram: "RS", role: "Developer Experience Eng", arrangement: "Remote", salary: "$160k–$180k", stage: "offer" },
];

const NAV_ITEMS: Array<{
  id: PreviewTabId;
  label: string;
  route: string;
  icon: RemixiconComponentType;
}> = [
  { id: "mission", label: "Mission Control", route: "/dashboard", icon: RiDashboardLine },
  { id: "jobs", label: "Job Discovery", route: "/dashboard/jobs", icon: RiSearchLine },
  { id: "tailor", label: "Resume Writer", route: "/dashboard/tailor", icon: RiFileTextLine },
  { id: "pipeline", label: "Pipeline CRM", route: "/dashboard/applications", icon: RiKanbanView },
  { id: "linkedin", label: "LinkedIn Optimizer", route: "/dashboard/linkedin", icon: RiSparklingLine },
  { id: "profile", label: "Master Profile", route: "/dashboard/resume", icon: RiUserLine },
];

const WEEKLY_ACTIVITY: SubmissionWeekPoint[] = [
  { key: "w1", label: "Nov 2", fullLabel: "Week of Nov 2", count: 2 },
  { key: "w2", label: "Nov 9", fullLabel: "Week of Nov 9", count: 3 },
  { key: "w3", label: "Nov 16", fullLabel: "Week of Nov 16", count: 1 },
  { key: "w4", label: "Nov 23", fullLabel: "Week of Nov 23", count: 5 },
  { key: "w5", label: "Nov 30", fullLabel: "Week of Nov 30", count: 3 },
  { key: "w6", label: "Dec 7", fullLabel: "Week of Dec 7", count: 4 },
];

const NEXT_STAGE: Record<PreviewStage, PreviewStage | null> = {
  saved: "applied",
  applied: "interviewing",
  interviewing: "offer",
  offer: null,
};

const STAGE_META: Array<{ id: PreviewStage; label: string }> = [
  { id: "saved", label: "Saved" },
  { id: "applied", label: "Applied" },
  { id: "interviewing", label: "Interviewing" },
  { id: "offer", label: "Offer" },
];

export function ProductShowcase() {
  const shouldReduceMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<PreviewTabId>("jobs");
  const [jobFeedMode, setJobFeedMode] = useState<"personalized" | "recent" | "global">("personalized");
  const [jobQuery, setJobQuery] = useState("");
  const [selectedStack, setSelectedStack] = useState<string | null>(null);
  const [savedJobIds, setSavedJobIds] = useState<string[]>(["stripe"]);
  const [tailorJobId, setTailorJobId] = useState<string>("stripe");
  const [tailorPaneTab, setTailorPaneTab] = useState<"resume" | "cover" | "audit">("resume");
  const [showDiff, setShowDiff] = useState(true);
  const [coverTone, setCoverTone] = useState<"technical" | "executive" | "warm">("technical");
  const [approvedGapSkills, setApprovedGapSkills] = useState<string[]>([]);
  const [pipelineItems, setPipelineItems] = useState<PreviewPipelineItem[]>(INITIAL_PIPELINE);
  const [linkedinTone, setLinkedinTone] = useState<"modern_tech" | "executive" | "warm">("modern_tech");
  const [isTailoringPreview, setIsTailoringPreview] = useState(false);
  const [uploadedPreviewFile, setUploadedPreviewFile] = useState<{ name: string; size: number } | null>(null);
  const [isParsingProfile, setIsParsingProfile] = useState(false);
  const [showAllPreviewJobs, setShowAllPreviewJobs] = useState(false);
  const [mobilePipelineStage, setMobilePipelineStage] = useState<PreviewStage>("saved");
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  const triggerPreviewTailor = () => {
    if (isTailoringPreview) return;
    setIsTailoringPreview(true);
    timersRef.current.push(
      setTimeout(() => {
        setIsTailoringPreview(false);
        toast.success("3-pass tailor pass refreshed", {
          description: `${activeTailorJob.company} · ${activeTailorJob.title}`,
        });
      }, 1100)
    );
  };

  const headerRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.65,
    start: "top 88%",
  });

  const frameRef = useGsapReveal<HTMLDivElement>({
    preset: "scale-up",
    single: true,
    duration: 0.72,
    start: "top 86%",
  });

  const filteredJobs = useMemo(() => {
    const q = jobQuery.trim().toLowerCase();
    const list = PREVIEW_JOBS.filter((job) => {
      const matchesQuery =
        !q ||
        job.title.toLowerCase().includes(q) ||
        job.company.toLowerCase().includes(q) ||
        job.stack.some((tag) => tag.toLowerCase().includes(q));
      const matchesStack = !selectedStack || job.stack.includes(selectedStack);
      return matchesQuery && matchesStack;
    });
    if (jobFeedMode === "recent") {
      return [...list].sort((a, b) => Number(b.freshnessHighlight) - Number(a.freshnessHighlight));
    }
    return list;
  }, [jobQuery, selectedStack, jobFeedMode]);

  const activeTailorJob =
    PREVIEW_JOBS.find((j) => j.id === tailorJobId) ?? PREVIEW_JOBS[0];

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[1];

  const missionStats = useMemo<Stat[]>(() => {
    const interviewingCount = pipelineItems.filter((i) => i.stage === "interviewing").length;
    const offersCount = pipelineItems.filter((i) => i.stage === "offer").length;
    return [
      {
        icon: RiBriefcaseLine,
        label: "Active applications",
        value: String(pipelineItems.length),
        delta: "Tracked",
        deltaColor: "lime",
      },
      {
        icon: RiSendPlaneLine,
        label: "Submitted this week",
        value: "4",
        delta: "UTC week",
        deltaColor: "neutral",
      },
      {
        icon: RiChatCheckLine,
        label: "Interviewing",
        value: String(interviewingCount),
        delta: interviewingCount > 0 ? "Active loops" : "None yet",
        deltaColor: interviewingCount > 0 ? "lime" : "neutral",
      },
      {
        icon: RiAwardLine,
        label: "Offers",
        value: String(offersCount),
        delta: offersCount > 0 ? "Ready" : "Pending",
        deltaColor: offersCount > 0 ? "lime" : "neutral",
      },
    ];
  }, [pipelineItems]);

  const toggleSaveJob = (job: PreviewJob) => {
    const alreadySaved = savedJobIds.includes(job.id);
    setSavedJobIds((prev) =>
      alreadySaved ? prev.filter((item) => item !== job.id) : [...prev, job.id]
    );
    toast.success(alreadySaved ? "Removed from saved" : "Saved to workspace", {
      description: `${job.title} at ${job.company}`,
    });
  };

  const openTailorForJob = (id: string) => {
    setTailorJobId(id);
    setTailorPaneTab("resume");
    setActiveTab("tailor");
  };

  const advancePipelineItem = (id: string) => {
    const target = pipelineItems.find((item) => item.id === id);
    const next = target ? NEXT_STAGE[target.stage] : null;
    if (!target || !next) return;
    setPipelineItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, stage: next } : item))
    );
    toast.success(`Moved to ${next}`, {
      description: `${target.role} · ${target.company}`,
    });
  };

  const coverLetterHook = useMemo(() => {
    if (coverTone === "executive") {
      return `Having tracked ${activeTailorJob.company}'s product velocity, the ${activeTailorJob.title} mandate aligns directly with my track record scaling revenue-critical platforms.`;
    }
    if (coverTone === "warm") {
      return `I am excited to apply for the ${activeTailorJob.title} role at ${activeTailorJob.company}. Your engineering craft and product clarity mirror how I build every day.`;
    }
    return `${activeTailorJob.company}'s bar for ${activeTailorJob.title} maps directly to my production work across ${activeTailorJob.mustHave.join(", ")}.`;
  }, [activeTailorJob, coverTone]);

  const linkedinHeadline = useMemo(() => {
    if (linkedinTone === "executive") {
      return "Staff Product Engineer | Scaling High-Throughput TypeScript & Design Systems Platforms";
    }
    if (linkedinTone === "warm") {
      return "Product-Minded Engineer | Building Fast, Accessible React & Next.js Experiences";
    }
    return "Senior Full-Stack & Product Engineer · TypeScript, React, Distributed Systems (99.99% SLA)";
  }, [linkedinTone]);

  const viewMotionProps = shouldReduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -6 },
        transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const },
      };

  return (
    <section
      id="product-preview"
      className="scroll-mt-24 border-b border-[#E5E1D8]/60 bg-white py-14 sm:py-28"
    >
      <div className="mx-auto max-w-[1220px] px-4 sm:px-6">
        {/* Editorial Section Header */}
        <div ref={headerRef} className="mx-auto mb-8 max-w-2xl text-center sm:mb-14">
          <span className="mb-4 inline-block rounded-full border border-[#E5E1D8] bg-[#FAF7F0] px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A]">
            Inside the workspace
          </span>
          <h2
            className="text-3xl font-bold leading-[1.12] tracking-[-0.02em] text-[#16213A] sm:text-5xl"
            style={{ textWrap: "balance" }}
          >
            See what you actually{" "}
            <span className="font-serif font-normal italic text-[#2D5F8A]">
              work in
            </span>{" "}
            every day.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-[#5B6478] sm:text-base">
            Click through the actual Hunt Deck workspace — switch tabs, inspect match breakdowns, toggle 3-pass resume diffs, and move applications across your pipeline.
          </p>
        </div>

        {/* Interactive Application Shell Frame */}
        <div
          ref={frameRef}
          className="rounded-2xl sm:rounded-3xl border border-[#E5E1D8] bg-[#FAF7F0] p-1.5 shadow-2xl shadow-[#16213A]/10 sm:p-4"
        >
          <div className="flex lg:min-h-[620px] overflow-hidden rounded-xl sm:rounded-2xl border border-separator-border bg-background-secondary-default text-text-primary">
            {/* Mirror of src/components/dashboard/Sidebar.tsx */}
            <aside
              aria-label="Workspace preview navigation"
              className="hidden w-60 shrink-0 flex-col justify-between border-e border-separator-border bg-background-primary-default p-4 lg:flex"
            >
              <div className="space-y-5">
                <div className="flex items-center gap-3 px-1">
                  <span
                    className="flex size-9 items-center justify-center rounded-xl bg-accent-900 text-headline-medium text-accent-50"
                    aria-hidden="true"
                  >
                    H
                  </span>
                  <div>
                    <strong className="block text-body-medium text-text-primary">
                      Hunt Deck
                    </strong>
                    <span className="text-caption-1-regular text-text-secondary">
                      Career workspace
                    </span>
                  </div>
                </div>

                <nav aria-label="Workspace views" className="space-y-1">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        aria-current={active ? "page" : undefined}
                        className={cx(
                          "relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-start text-body-2-medium outline-none transition-colors active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                          active
                            ? "text-text-primary"
                            : "text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary"
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId={shouldReduceMotion ? undefined : "showcase-sidebar-active"}
                            transition={{ type: "spring", stiffness: 420, damping: 32 }}
                            className="absolute inset-0 rounded-xl bg-background-secondary-default"
                            aria-hidden="true"
                          />
                        )}
                        <Icon className="relative z-10 size-5 shrink-0" aria-hidden={true} />
                        <span className="relative z-10 truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="space-y-3 border-t border-separator-border pt-4">
                <div className="space-y-1.5 rounded-3xl border border-border-button-default bg-background-secondary-default p-4">
                  <p className="text-body-medium text-text-primary">This week</p>
                  <p className="text-body-2-regular text-text-secondary">
                    4 recorded submissions
                  </p>
                  <p className="text-caption-1-regular text-text-tertiary">
                    Monday to Sunday · UTC
                  </p>
                </div>
              </div>
            </aside>

            {/* Right Main Workspace Column */}
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Mirror of src/components/dashboard/TopBar.tsx */}
              <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-separator-border bg-background-primary-default/90 px-4 py-2.5 backdrop-blur-md sm:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <TooltipTrigger delay={150}>
                    <Focusable>
                      <button
                        type="button"
                        onClick={() => setActiveTab("jobs")}
                        className="flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-border-button-default bg-background-secondary-default px-3 text-body-2-regular text-text-secondary transition-colors hover:border-border-button-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring sm:max-w-72"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <RiSearchLine className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
                          <span className="truncate">Search opportunities</span>
                        </span>
                        <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
                      </button>
                    </Focusable>
                    <Tooltip>Jump to Job Discovery search</Tooltip>
                  </TooltipTrigger>
                  <Chip variant="caption" color="soft" className="hidden font-mono sm:inline-flex">
                    {activeNav.route}
                  </Chip>
                </div>

                <div className="flex items-center gap-2.5">
                  <TooltipTrigger delay={150}>
                    <Focusable>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("jobs");
                          toast.success("3 high-match roles detected", {
                            description: "Showing fresh direct ATS matches.",
                          });
                        }}
                        aria-label="Preview first-mover alerts"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-button-default bg-background-primary-default px-2.5 text-text-secondary transition-colors hover:bg-background-secondary-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                      >
                        <RiNotification3Line className="size-4 shrink-0" aria-hidden="true" />
                        <Counter color="primary">3</Counter>
                      </button>
                    </Focusable>
                    <Tooltip>First-mover alerts (3 new)</Tooltip>
                  </TooltipTrigger>
                  <div className="flex items-center gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-2.5 py-1.5">
                    <Avatar initials="AC" size="sm" alt="Alex Carter" />
                    <span className="hidden text-body-2-medium text-text-primary sm:inline">
                      Alex Carter
                    </span>
                  </div>
                </div>
              </header>

              {/* Mobile / Tablet Switcher */}
              <div className="flex gap-1.5 overflow-x-auto snap-x border-b border-separator-border bg-background-primary-default px-3 py-2 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={cx(
                        "inline-flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-xl border px-3 text-body-2-medium transition-colors focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                        active
                          ? "border-transparent bg-button-primary text-text-white shadow-xs"
                          : "border-border-button-default bg-background-secondary-default text-text-secondary"
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden={true} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Active Workspace View Content with Smooth Transition */}
              <div className="flex-1 p-3 sm:p-6">
                <AnimatePresence mode="wait">
                  <motion.div key={activeTab} {...viewMotionProps} className="space-y-4">
                    {activeTab === "mission" && (
                      <>
                        <div className="flex flex-wrap items-end justify-between gap-3">
                          <div>
                            <h3 className="text-title-2-medium text-text-primary">Mission Control</h3>
                            <p className="mt-1 text-body-2-regular text-text-secondary">
                              Your saved profile, applications and next steps.
                            </p>
                          </div>
                          <Button
                            variant="primary"
                            className="min-h-11"
                            trailingIcon={RiArrowRightLine}
                            onClick={() => setActiveTab("jobs")}
                          >
                            Find opportunities
                          </Button>
                        </div>

                        {/* Shared BoardUI StatCards inside crisp white container */}
                        <section className="rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-5">
                          <StatCards variant="plain" stats={missionStats} />
                        </section>

                        <div className="grid gap-4 lg:grid-cols-3">
                          <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-2">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="text-title-3-semibold text-text-primary">
                                Recent applications
                              </h4>
                              <Button
                                variant="ghost"
                                size="small"
                                className="min-h-11"
                                trailingIcon={RiArrowRightLine}
                                onClick={() => setActiveTab("pipeline")}
                              >
                                View pipeline
                              </Button>
                            </div>
                            <ul className="mt-2 divide-y divide-separator-border">
                              {pipelineItems.slice(1, 4).map((app) => (
                                <li
                                  key={app.id}
                                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-body-medium text-text-primary">
                                      {app.role}
                                    </p>
                                    <p className="text-body-2-regular text-text-secondary">
                                      {app.company} · {app.stage.charAt(0).toUpperCase() + app.stage.slice(1)}
                                    </p>
                                  </div>
                                  <Button
                                    variant="secondary"
                                    size="small"
                                    className="min-h-11"
                                    onClick={() => setActiveTab("pipeline")}
                                  >
                                    Review
                                  </Button>
                                </li>
                              ))}
                            </ul>

                            <div className="mt-4 space-y-2 border-t border-separator-border pt-4">
                              <Meter label="Applied" value={7} maxValue={14} valueLabel="7" tone="accent" size="sm" />
                              <Meter label="Interviewing" value={3} maxValue={14} valueLabel="3" tone="accent" size="sm" />
                              <Meter label="Offers" value={1} maxValue={14} valueLabel="1" tone="success" size="sm" />
                            </div>
                          </div>

                          {/* Shared BoardUI SubmissionActivityChart */}
                          <SubmissionActivityChart weeks={WEEKLY_ACTIVITY} />
                        </div>
                      </>
                    )}

                    {activeTab === "jobs" && (
                      <>
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h3 className="text-title-2-medium text-text-primary">Job Discovery</h3>
                            <p className="mt-1 text-body-2-regular text-text-secondary">
                              Vector-ranked direct ATS listings tuned to your primary resume and saved preferences.
                            </p>
                          </div>
                          <SegmentedControl
                            aria-label="Job feed source"
                            selectedKeys={[jobFeedMode]}
                            className="w-full sm:w-auto shrink-0"
                            onSelectionChange={(keys) => {
                              const first = keys.values().next().value;
                              if (first === "personalized" || first === "recent" || first === "global") {
                                setJobFeedMode(first);
                              }
                            }}
                          >
                            <SegmentedControlItem id="personalized" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                              Personalized
                            </SegmentedControlItem>
                            <SegmentedControlItem id="recent" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                              Recent
                            </SegmentedControlItem>
                            <SegmentedControlItem id="global" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                              <span className="sm:hidden">Global</span>
                              <span className="hidden sm:inline">Global search</span>
                            </SegmentedControlItem>
                          </SegmentedControl>
                        </div>

                        {/* BoardUI SearchField + Stack Filter Pills */}
                        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-2.5 sm:p-3">
                          <SearchField
                            aria-label="Filter preview jobs"
                            placeholder="Filter by role, company, or skill..."
                            value={jobQuery}
                            onChange={setJobQuery}
                            shape="rounded"
                            className="min-w-0 w-full sm:min-w-52 sm:flex-1"
                          />
                          <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 w-full sm:w-auto overflow-x-auto pb-0.5 sm:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                            {["TypeScript", "React", "Design Systems", "Distributed Systems"].map((tag) => {
                              const active = selectedStack === tag;
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => setSelectedStack(active ? null : tag)}
                                  className={cx(
                                    "min-h-9 shrink-0 rounded-full border px-3 text-caption-1-medium transition-colors active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-border-focus-ring",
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
                        </div>

                        {filteredJobs.length === 0 ? (
                          <div className="flex flex-col items-start gap-3 rounded-3xl border border-border-button-default bg-background-primary-default p-6">
                            <h4 className="text-headline-medium text-text-primary">
                              No matching preview roles
                            </h4>
                            <p className="text-body-2-regular text-text-secondary">
                              Clear your search query or selected stack filter to view all sample listings.
                            </p>
                            <Button
                              variant="secondary"
                              size="small"
                              className="min-h-11"
                              onClick={() => {
                                setJobQuery("");
                                setSelectedStack(null);
                              }}
                            >
                              Reset filters
                            </Button>
                          </div>
                        ) : (
                          <>
                            <div className="grid gap-3 md:grid-cols-2">
                              {filteredJobs.map((job, idx) => {
                                const isSaved = savedJobIds.includes(job.id);
                                return (
                                  <article
                                    key={job.id}
                                    className={cx(
                                      "flex-col justify-between gap-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2D5F8A]/40 hover:shadow-md",
                                      idx >= 2 && !showAllPreviewJobs ? "hidden md:flex" : "flex"
                                    )}
                                  >
                                  <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex min-w-0 items-center gap-2">
                                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border-button-default bg-background-secondary-default text-caption-1-semibold text-text-primary">
                                          {job.monogram}
                                        </span>
                                        <p className="truncate text-body-2-regular text-text-secondary">
                                          {job.company} · {job.atsPlatform}
                                        </p>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <Chip
                                          variant="caption"
                                          color={job.freshnessHighlight ? "lime" : "soft"}
                                        >
                                          {job.freshness}
                                        </Chip>
                                        <Chip variant="caption" color="soft">
                                          Direct ATS
                                        </Chip>
                                      </div>
                                    </div>

                                    <div>
                                      <h4 className="text-title-3-semibold text-text-primary">
                                        {job.title}
                                      </h4>
                                      <p className="mt-1 text-body-2-regular text-text-secondary">
                                        {job.location} · {job.salary}
                                      </p>
                                    </div>

                                    <CompatibilityRating
                                      score={job.score}
                                      label="Resume similarity"
                                      explanation="Computed from 1,024-dim BGE vector similarity + target role preferences. Click to inspect factors."
                                      factors={job.factors}
                                    />

                                    <div className="flex flex-wrap gap-1.5">
                                      <Chip variant="caption" color="soft">
                                        Selected role
                                      </Chip>
                                      {job.stack.map((tag) => (
                                        <span
                                          key={tag}
                                          className="rounded-full border border-border-button-default bg-background-secondary-default px-2.5 py-0.5 text-caption-1-regular text-text-secondary"
                                        >
                                          {tag}
                                        </span>
                                      ))}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 border-t border-separator-border pt-3">
                                    <Button
                                      variant="primary"
                                      size="small"
                                      className="min-h-11 flex-1"
                                      trailingIcon={RiSparklingLine}
                                      onClick={() => openTailorForJob(job.id)}
                                    >
                                      Tailor resume
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      size="small"
                                      className="min-h-11"
                                      leadingIcon={isSaved ? RiBookmarkFill : RiBookmarkLine}
                                      onClick={() => toggleSaveJob(job)}
                                    >
                                      {isSaved ? "Saved" : "Save"}
                                    </Button>
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                          {filteredJobs.length > 2 && (
                            <div className="md:hidden">
                              <Button
                                type="button"
                                variant="secondary"
                                size="small"
                                className="min-h-11 w-full justify-center"
                                onClick={() => setShowAllPreviewJobs((prev) => !prev)}
                              >
                                {showAllPreviewJobs
                                  ? "Show fewer preview roles"
                                  : `Show ${filteredJobs.length - 2} more preview roles`}
                              </Button>
                            </div>
                          )}
                          </>
                        )}
                      </>
                    )}

                    {activeTab === "tailor" && (
                      <div className="grid gap-4 lg:grid-cols-12">
                        {/* Left: JobIntelligencePane mirror */}
                        <aside className="space-y-4 rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-5 lg:col-span-5">
                          <div className="flex flex-col items-stretch gap-2 border-b border-separator-border pb-3 sm:flex-row sm:items-center sm:justify-between">
                            <span className="text-caption-1-semibold uppercase tracking-wider text-[#2D5F8A]">
                              Target Job Intelligence
                            </span>
                            <select
                              aria-label="Switch target job in preview"
                              value={activeTailorJob.id}
                              onChange={(e) => setTailorJobId(e.target.value)}
                              className="min-h-10 sm:min-h-9 w-full sm:w-auto max-w-full truncate rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 text-caption-1-medium text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                            >
                              {PREVIEW_JOBS.map((j) => (
                                <option key={j.id} value={j.id}>
                                  {j.company} · {j.title}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <h3 className="text-title-3-semibold text-text-primary">
                              {activeTailorJob.title}
                            </h3>
                            <p className="mt-1 text-body-2-regular text-text-secondary">
                              {activeTailorJob.company} · {activeTailorJob.location} · {activeTailorJob.salary}
                            </p>
                          </div>

                          <CompatibilityRating
                            score={activeTailorJob.score}
                            label="Candidate fit"
                            variant="compact"
                            factors={activeTailorJob.factors}
                          />

                          <div className="space-y-2">
                            <p className="text-caption-1-semibold uppercase tracking-wider text-text-secondary">
                              Verified skill overlap
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {activeTailorJob.mustHave.map((skill) => (
                                <Chip key={skill} variant="caption" color="lime">
                                  {skill}
                                </Chip>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold text-text-primary">
                                Skill gap check
                              </span>
                              <Chip
                                variant="caption"
                                color={
                                  approvedGapSkills.includes(activeTailorJob.missingSkill)
                                    ? "lime"
                                    : "yellow"
                                }
                              >
                                {approvedGapSkills.includes(activeTailorJob.missingSkill)
                                  ? "Approved"
                                  : "Review"}
                              </Chip>
                            </div>
                            <p className="text-caption-1-regular text-text-secondary">
                              Confirm only if you have real experience with{" "}
                              <strong className="text-text-primary">{activeTailorJob.missingSkill}</strong>.
                            </p>
                            <Button
                              variant="secondary"
                              size="small"
                              className="min-h-10"
                              leadingIcon={RiCheckLine}
                              onClick={() => {
                                if (!approvedGapSkills.includes(activeTailorJob.missingSkill)) {
                                  setApprovedGapSkills((prev) => [...prev, activeTailorJob.missingSkill]);
                                  toast.success("Skill confirmed", {
                                    description: `Added "${activeTailorJob.missingSkill}" to verified facts.`,
                                  });
                                }
                              }}
                            >
                              {approvedGapSkills.includes(activeTailorJob.missingSkill)
                                ? "Added to verified facts"
                                : `Approve "${activeTailorJob.missingSkill}"`}
                            </Button>
                          </div>
                        </aside>

                        {/* Right: TailorWorkspacePane mirror using real BoardUI Tabs */}
                        <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-5 lg:col-span-7">
                          <Tabs
                            selectedKey={tailorPaneTab}
                            onSelectionChange={(key) =>
                              setTailorPaneTab(key as "resume" | "cover" | "audit")
                            }
                          >
                            <div className="max-w-full overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                              <TabList aria-label="Tailoring workspace sections" className="w-max sm:w-auto">
                                <Tab id="resume" icon={RiFileTextLine} className="min-h-11 shrink-0">
                                  ATS Resume
                                </Tab>
                                <Tab id="cover" icon={RiMailLine} className="min-h-11 shrink-0">
                                  Cover Letter
                                </Tab>
                                <Tab id="audit" icon={RiShieldCheckLine} count={96} className="min-h-11 shrink-0">
                                  Pre-Flight Audit
                                </Tab>
                              </TabList>
                            </div>

                            <TabPanel id="resume" className="space-y-3 pt-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="text-body-medium text-text-primary">
                                    3-Pass Grounded Bullet Rewrite
                                  </p>
                                  <p className="text-caption-1-regular text-text-secondary">
                                    Preserves verified metrics — never invents experience.
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                    variant="secondary"
                                    size="small"
                                    className="min-h-10"
                                    leadingIcon={RiSparklingLine}
                                    disabled={isTailoringPreview}
                                    onClick={triggerPreviewTailor}
                                  >
                                    {isTailoringPreview ? "Tailoring…" : "Re-run AI Tailor"}
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    size="small"
                                    className="min-h-10"
                                    leadingIcon={RiGitBranchLine}
                                    onClick={() => setShowDiff((d) => !d)}
                                  >
                                    {showDiff ? "Hide diff" : "Show diff"}
                                  </Button>
                                </div>
                              </div>

                              {isTailoringPreview && (
                                <div className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                                  <AgentThinking
                                    variant="spin"
                                    tone="accent"
                                    label={`Rewriting 3-pass bullets for ${activeTailorJob.company}`}
                                  />
                                  <ProgressBar
                                    isIndeterminate
                                    aria-label="Tailoring resume bullets"
                                    size="sm"
                                  />
                                </div>
                              )}

                              <AnimatePresence initial={false}>
                                {showDiff && (
                                  <motion.div
                                    key="diff-original"
                                    initial={shouldReduceMotion ? false : { opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={shouldReduceMotion ? undefined : { opacity: 0, height: 0 }}
                                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                                    className="overflow-hidden"
                                  >
                                    <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5 text-body-2-regular text-text-tertiary">
                                      <span className="mb-1 block text-caption-1-semibold uppercase tracking-wider text-text-tertiary">
                                        Original bullet
                                      </span>
                                      <p className="line-through">{activeTailorJob.originalBullet}</p>
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>

                              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 text-body-2-regular text-text-primary">
                                <span className="mb-1 flex items-center gap-1.5 text-caption-1-semibold uppercase tracking-wider text-emerald-800">
                                  <RiSparklingLine className="size-3.5" aria-hidden="true" />
                                  Tailored for {activeTailorJob.company}
                                </span>
                                <p className="font-medium leading-relaxed">
                                  {activeTailorJob.tailoredBullet}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                                <span className="inline-flex items-center gap-1.5 text-caption-1-medium text-text-secondary">
                                  <RiShieldCheckLine className="size-4 text-emerald-700" aria-hidden="true" />
                                  Single-column ATS PDF &amp; DOCX ready
                                </span>
                                <ButtonLink
                                  href="/signup"
                                  variant="secondary"
                                  size="small"
                                  className="min-h-11 sm:min-h-10 w-full sm:w-auto justify-center"
                                  trailingIcon={RiArrowRightLine}
                                >
                                  Tailor yours
                                </ButtonLink>
                              </div>
                            </TabPanel>

                            <TabPanel id="cover" className="space-y-3 pt-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-body-medium text-text-primary">
                                  Grounded Cover Letter
                                </span>
                                <SegmentedControl
                                  aria-label="Cover letter tone"
                                  selectedKeys={[coverTone]}
                                  className="w-full sm:w-auto"
                                  onSelectionChange={(keys) => {
                                    const first = keys.values().next().value;
                                    if (first === "technical" || first === "executive" || first === "warm") {
                                      setCoverTone(first);
                                    }
                                  }}
                                >
                                  <SegmentedControlItem id="technical" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                                    Technical
                                  </SegmentedControlItem>
                                  <SegmentedControlItem id="executive" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                                    Executive
                                  </SegmentedControlItem>
                                  <SegmentedControlItem id="warm" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                                    Warm
                                  </SegmentedControlItem>
                                </SegmentedControl>
                              </div>
                              <div className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default p-4 text-body-2-regular leading-relaxed text-text-primary">
                                <p>{coverLetterHook}</p>
                                <p className="text-text-secondary">
                                  {activeTailorJob.tailoredBullet} Every detail is traced to your primary resume before export.
                                </p>
                              </div>
                            </TabPanel>

                            <TabPanel id="audit" className="space-y-3 pt-2">
                              <ProgressBar label="Overall ATS readiness" value={96} size="lg" />
                              <Meter label="JD keyword density" value={96} valueLabel="96%" tone="success" size="sm" />
                              <Meter label="Quantified impact bullets" value={92} valueLabel="92%" tone="success" size="sm" />
                              <Meter label="Single-column ATS parser safety" value={100} valueLabel="100%" tone="success" size="sm" />
                              <p className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5 text-caption-1-regular text-text-secondary">
                                Verified against standard Greenhouse &amp; Ashby parser rules: zero multi-column tables, zero hidden text, clickable portfolio links preserved.
                              </p>
                            </TabPanel>
                          </Tabs>
                        </div>
                      </div>
                    )}

                    {activeTab === "pipeline" && (
                      <>
                        <div className="flex flex-wrap items-end justify-between gap-3">
                          <div>
                            <h3 className="text-title-2-medium text-text-primary">Pipeline CRM</h3>
                            <p className="mt-1 text-body-2-regular text-text-secondary">
                              Track stages, follow-up reminders, and supervised ATS pre-flight checks in one board.
                            </p>
                          </div>
                          <Button
                            variant="secondary"
                            size="small"
                            className="min-h-10"
                            onClick={() => setPipelineItems(INITIAL_PIPELINE)}
                          >
                            Reset demo board
                          </Button>
                        </div>

                        {/* Mobile Stage Filter Pills (reduces vertical stacking on phones) */}
                        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                          {STAGE_META.map((stage) => {
                            const count = pipelineItems.filter((item) => item.stage === stage.id).length;
                            const active = mobilePipelineStage === stage.id;
                            return (
                              <button
                                key={stage.id}
                                type="button"
                                onClick={() => setMobilePipelineStage(stage.id)}
                                className={cx(
                                  "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-caption-1-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                                  active
                                    ? "border-transparent bg-button-primary text-text-white"
                                    : "border-border-button-default bg-background-primary-default text-text-secondary"
                                )}
                              >
                                <span>{stage.label}</span>
                                <span className={cx("text-[11px] tabular-nums", active ? "text-white/80" : "text-text-tertiary")}>
                                  {count}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                          {STAGE_META.map((stage) => {
                            const cards = pipelineItems.filter((item) => item.stage === stage.id);
                            return (
                              <div
                                key={stage.id}
                                className={cx(
                                  "flex-col gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3",
                                  stage.id !== mobilePipelineStage ? "hidden sm:flex" : "flex"
                                )}
                              >
                                <div className="flex items-center justify-between px-1">
                                  <span className="text-body-2-medium text-text-primary">
                                    {stage.label}
                                  </span>
                                  <Counter color="neutral">{cards.length}</Counter>
                                </div>
                                <div className="space-y-2">
                                  {cards.map((card) => (
                                    <div
                                      key={card.id}
                                      className="space-y-2.5 rounded-2xl border border-[#E5E1D8] bg-white p-3.5 shadow-2xs transition-shadow hover:shadow-md"
                                    >
                                      <div className="flex items-center gap-2.5">
                                        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#16213A] text-xs font-bold text-white">
                                          {card.monogram}
                                        </span>
                                        <div className="min-w-0">
                                          <p className="truncate text-xs font-bold text-[#16213A]">
                                            {card.role}
                                          </p>
                                          <p className="truncate text-[11px] text-[#5B6478]">
                                            {card.company}
                                          </p>
                                        </div>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5B6478]">
                                        <span className="inline-flex items-center gap-1">
                                          <RiBriefcaseLine className="size-3.5 text-[#2D5F8A]" aria-hidden="true" />
                                          {card.arrangement}
                                        </span>
                                        <span className="font-mono text-[10px]">{card.salary}</span>
                                      </div>
                                      {card.followUp && (
                                        <div className="flex items-center gap-1 text-[10.5px] font-medium text-[#2D5F8A]">
                                          <RiTimeLine className="size-3.5 shrink-0" aria-hidden="true" />
                                          <span>{card.followUp}</span>
                                        </div>
                                      )}
                                      {NEXT_STAGE[card.stage] && (
                                        <button
                                          type="button"
                                          onClick={() => advancePipelineItem(card.id)}
                                          className="inline-flex min-h-9 w-full items-center justify-center gap-1 rounded-lg border border-border-button-default bg-background-secondary-default px-2.5 text-caption-1-medium text-text-primary transition-colors hover:bg-background-tertiary-default active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                                        >
                                          <span>Move to {NEXT_STAGE[card.stage]}</span>
                                          <RiArrowRightLine className="size-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {activeTab === "linkedin" && (
                      <div className="grid gap-4 lg:grid-cols-12">
                        {/* Left ScoreRing & section breakdown */}
                        <div className="space-y-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-5">
                          <div className="flex items-center gap-4">
                            <ScoreRing value={84} max={100} label="Overall" size="lg" />
                            <div>
                              <h3 className="text-title-3-semibold text-text-primary">
                                Profile Readiness
                              </h3>
                              <p className="mt-1 text-body-2-regular text-text-secondary">
                                Benchmarked against live job keywords from your target roles.
                              </p>
                            </div>
                          </div>
                          <div className="space-y-2.5 border-t border-separator-border pt-4">
                            <Meter label="Headline · 9 / 10" value={90} valueLabel="90%" tone="success" size="sm" />
                            <Meter label="About first-fold · 8 / 10" value={80} valueLabel="80%" tone="success" size="sm" />
                            <Meter label="Experience XYZ impact · 8 / 10" value={80} valueLabel="80%" tone="success" size="sm" />
                            <Meter label="Skills coverage · 9 / 10" value={90} valueLabel="90%" tone="success" size="sm" />
                          </div>
                        </div>

                        {/* Right Tone & 265-char fold optimizer */}
                        <div className="space-y-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-7">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-3">
                            <div>
                              <h3 className="text-headline-medium text-text-primary">
                                Headline &amp; 265-Char Fold Optimizer
                              </h3>
                              <p className="text-caption-1-regular text-text-secondary">
                                Grounded strictly in your verified resume evidence.
                              </p>
                            </div>
                            <SegmentedControl
                              aria-label="LinkedIn tone"
                              selectedKeys={[linkedinTone]}
                              className="w-full sm:w-auto"
                              onSelectionChange={(keys) => {
                                const first = keys.values().next().value;
                                if (first === "modern_tech" || first === "executive" || first === "warm") {
                                  setLinkedinTone(first);
                                }
                              }}
                            >
                              <SegmentedControlItem id="modern_tech" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                                <span className="sm:hidden">Modern</span>
                                <span className="hidden sm:inline">Modern Tech</span>
                              </SegmentedControlItem>
                              <SegmentedControlItem id="executive" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                                Executive
                              </SegmentedControlItem>
                              <SegmentedControlItem id="warm" className="min-h-10 sm:min-h-9 flex-1 sm:flex-initial">
                                Warm
                              </SegmentedControlItem>
                            </SegmentedControl>
                          </div>

                          <div className="space-y-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold uppercase tracking-wider text-[#2D5F8A]">
                                Search-ranked headline
                              </span>
                              <Chip variant="caption" color="lime">
                                94 search score
                              </Chip>
                            </div>
                            <p className="text-body-medium text-text-primary">{linkedinHeadline}</p>
                          </div>

                          <div className="space-y-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold uppercase tracking-wider text-text-secondary">
                                Above-the-fold About hook
                              </span>
                              <span className="font-mono text-caption-1-semibold text-emerald-700">
                                206 / 265 chars
                              </span>
                            </div>
                            <p className="text-body-2-regular leading-relaxed text-text-primary">
                              Shipping fault-tolerant TypeScript platforms and accessible design systems at scale — cutting p95 latency by 38% across 12k+ enterprise accounts while keeping engineering handoffs crisp.
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeTab === "profile" && (
                      <div className="grid gap-4 lg:grid-cols-12">
                        <div className="space-y-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-7">
                          <div>
                            <h3 className="text-title-3-semibold text-text-primary">
                              Master Profile Ingestion
                            </h3>
                            <p className="mt-1 text-body-2-regular text-text-secondary">
                              Try dropping a file here — Hunt Deck validates, parses skills, and builds 1,024-dim embeddings.
                            </p>
                          </div>

                          <FileUpload
                            allowedExtensions={["pdf", "docx", "txt"]}
                            maxBytes={10 * 1024 * 1024}
                            renderFileIcon={() => (
                              <RiFilePdf2Line className="size-6 shrink-0 text-accent-500" aria-hidden="true" />
                            )}
                            onUploadComplete={(file) => {
                              setUploadedPreviewFile({ name: file.name, size: file.size });
                              setIsParsingProfile(true);
                              timersRef.current.push(
                                setTimeout(() => {
                                  setIsParsingProfile(false);
                                  toast.success("Sample baseline extracted", {
                                    description: `${file.name} (${formatFileSize(file.size)}) ready for job matching.`,
                                  });
                                }, 1200)
                              );
                            }}
                          />

                          {isParsingProfile && (
                            <div className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                              <AgentThinking
                                variant="infinity"
                                tone="accent"
                                label="Extracting skills & verifying dates"
                              />
                              <ProgressBar
                                isIndeterminate
                                aria-label="Extracting sample resume"
                                size="sm"
                              />
                            </div>
                          )}

                          {uploadedPreviewFile && !isParsingProfile && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default px-4 py-3">
                              <span className="truncate text-body-2-medium text-text-primary">
                                {uploadedPreviewFile.name} · {formatFileSize(uploadedPreviewFile.size)}
                              </span>
                              <Chip variant="caption" color="lime">
                                Parsed &amp; Ready
                              </Chip>
                            </div>
                          )}
                        </div>

                        <div className="space-y-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-5">
                          <div className="flex items-center justify-between gap-2 border-b border-separator-border pb-3">
                            <span className="text-headline-medium text-text-primary">
                              Hireability Snapshot
                            </span>
                            <Chip variant="caption" color="lime">
                              88 / 100
                            </Chip>
                          </div>

                          <ProgressBar label="Hireability readiness" value={88} size="md" />

                          <div className="space-y-2">
                            <p className="text-caption-1-semibold uppercase tracking-wider text-text-secondary">
                              Verified skills cloud
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {["TypeScript", "React", "Next.js", "Distributed Systems", "PostgreSQL"].map((skill) => (
                                <Chip key={skill} variant="caption" color="soft">
                                  {skill}
                                </Chip>
                              ))}
                            </div>
                          </div>

                          <div className="rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5 space-y-2">
                            <AgentThinking
                              variant="wave"
                              tone="accent"
                              label="Background vector sync active"
                              showTimer={false}
                              shimmer={false}
                            />
                            <p className="text-caption-1-regular text-text-secondary">
                              Sign up to upload your real CV and unlock automated X-Y-Z bullet coaching.
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* Honest Preview Footer Strip */}
          <div className="mt-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 px-2 py-1">
            <p className="text-xs text-[#5B6478]">
              Interactive preview using sample candidate data — upload your own resume to compute live match scores and ATS exports.
            </p>
            <Link
              href="/signup"
              className="inline-flex min-h-11 w-full sm:w-auto items-center justify-center gap-1.5 rounded-full bg-[#16213A] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#2D5F8A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A]"
            >
              <span>Try with your resume</span>
              <RiArrowRightLine className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
