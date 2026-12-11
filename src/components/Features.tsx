"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import gsap from "gsap";
import { useInView, useReducedMotion } from "framer-motion";
import {
  FileText,
  Sparkle,
  Check,
  Briefcase,
  Target,
} from "@phosphor-icons/react";
import {
  RiChatCheckLine,
  RiGitBranchLine,
  RiKanbanView,
  RiSparklingLine,
  RiTimeLine,
} from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Chip } from "@/components/base/badges/chip";
import { Meter } from "@/components/base/meter/meter";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cx } from "@/utils/cx";

/* ─────────────────────────────────────────────────────────────────────────────
   CARD 1 UI: Clean Stacked Master Profile + Tailor Studio Scorecard (no clipping)
   ───────────────────────────────────────────────────────────────────────────── */
function ResumeTailorVisual() {
  const shouldReduceMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.35 });
  const [matchPct, setMatchPct] = useState(96);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || shouldReduceMotion || !inView) return;

    const proxy = { pct: 74 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.2 });
      tl.call(() => {
        proxy.pct = 74;
        setMatchPct(74);
      })
        .fromTo(
          ".feat-back-card",
          { y: 6, opacity: 0.75 },
          { y: 0, opacity: 1, duration: 0.5, ease: "power2.out" }
        )
        .fromTo(
          ".feat-front-card",
          { y: 8 },
          { y: 0, duration: 0.5, ease: "power3.out" },
          "<0.08"
        )
        .to(
          proxy,
          {
            pct: 96,
            duration: 1.0,
            ease: "power2.out",
            onUpdate: () => setMatchPct(Math.round(proxy.pct)),
          },
          "<0.1"
        )
        .to({}, { duration: 2.2 });
    }, el);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectivePct = shouldReduceMotion ? 96 : matchPct;

  return (
    <div ref={rootRef} className="w-full flex flex-col justify-end select-none">
      {/* Upper Peek Card: Master Profile */}
      <div className="feat-back-card w-[92%] mx-auto -mb-3 rounded-t-2xl bg-background-secondary-default border border-border-button-default p-3.5 pb-5 shadow-sm">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-separator-border">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="w-5 h-5 rounded-md bg-background-primary-default border border-border-button-default flex items-center justify-center text-text-secondary shrink-0">
              <FileText size={11} weight="fill" />
            </div>
            <span className="text-[11px] font-bold text-text-primary truncate">
              Master Profile · Parsed
            </span>
          </div>
          <Chip variant="caption" color="soft">
            18 skills
          </Chip>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-2">
          {["TypeScript", "React", "Distributed Systems"].map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-md bg-background-primary-default border border-border-button-default text-[10.5px] font-medium text-text-primary"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>

      {/* Foreground Full-Width Card: Tailor Studio ATS Scorecard */}
      <div className="feat-front-card relative w-full rounded-2xl bg-background-primary-default border border-border-button-default p-4 shadow-xl shadow-[#16213A]/10 z-10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-5 h-5 rounded-md bg-[#16213A] text-white flex items-center justify-center text-[9px] font-bold shrink-0">
              ST
            </div>
            <span className="text-[11.5px] font-bold text-text-primary truncate">
              Tailor Studio
            </span>
          </div>
          <Chip variant="caption" color={effectivePct >= 95 ? "lime" : "blue"}>
            ATS {effectivePct} / 100
          </Chip>
        </div>

        <Meter
          label="JD Keyword Match"
          value={effectivePct}
          valueLabel={`${effectivePct}%`}
          tone="success"
          size="sm"
        />

        <div className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-separator-border">
          <span className="text-text-secondary font-medium inline-flex items-center gap-1 truncate">
            <RiGitBranchLine className="size-3 text-[#2D5F8A] shrink-0" aria-hidden="true" />
            3-Pass Bullet Diff
          </span>
          <span className="text-emerald-700 font-bold text-[10.5px] flex items-center gap-0.5 shrink-0">
            <Check size={10} weight="bold" /> Clean Export
          </span>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   CARD 2 UI: Stacked ATS Board Queue + Full-Width Similarity Card (zero overflow)
   ───────────────────────────────────────────────────────────────────────────── */
function JobMatchVisual() {
  const shouldReduceMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.35 });
  const [fitScore, setFitScore] = useState(94);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || shouldReduceMotion || !inView) return;

    const proxy = { score: 76 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.4, delay: 0.3 });
      tl.call(() => {
        proxy.score = 76;
        setFitScore(76);
      })
        .fromTo(
          ".feat-match-row",
          { opacity: 0.55, x: -5 },
          { opacity: 1, x: 0, duration: 0.35, stagger: 0.1, ease: "power2.out" }
        )
        .to(
          proxy,
          {
            score: 94,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => setFitScore(Math.round(proxy.score)),
          },
          "<0.05"
        )
        .to({}, { duration: 2.3 });
    }, el);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectiveFit = shouldReduceMotion ? 94 : fitScore;

  return (
    <div ref={rootRef} className="w-full flex flex-col justify-end select-none">
      {/* Upper Peek Card: Multi-Source Direct Feed */}
      <div className="w-[92%] mx-auto -mb-3 rounded-t-2xl bg-background-secondary-default border border-border-button-default p-3.5 pb-5 shadow-sm space-y-1.5">
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-separator-border">
          <span className="text-[11px] font-bold text-text-primary flex items-center gap-1.5 truncate">
            <Briefcase size={11} weight="bold" className="text-[#2D5F8A] shrink-0" />
            Direct Sources
          </span>
          <span className="text-[10.5px] font-semibold text-text-secondary shrink-0">Live ATS + Career</span>
        </div>

        <div className="space-y-1 text-[11px]">
          {[
            { code: "LN", label: "Linear · Ashby · 91%", tone: "bg-[#2D5F8A]" },
            { code: "WR", label: "Walk Reach · Career · Abuja", tone: "bg-[#16213A]" },
          ].map((item) => (
            <div key={item.label} className="feat-match-row flex items-center gap-1.5 min-w-0 text-text-primary font-medium">
              <span className={cx("w-4 h-4 rounded text-white text-[7px] font-bold flex items-center justify-center shrink-0", item.tone)}>
                {item.code}
              </span>
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Foreground Full-Width Card: Top Ranked Role + Clean Meter */}
      <div className="relative w-full rounded-2xl bg-background-primary-default border border-border-button-default p-4 shadow-xl shadow-[#16213A]/10 z-10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-5 h-5 rounded-md bg-[#16213A] text-white text-[8px] font-bold flex items-center justify-center shrink-0">
              ST
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary truncate leading-tight">
                Stripe · Staff Product
              </p>
              <p className="text-[10.5px] text-text-secondary truncate">
                GREENHOUSE · $185k–$215k
              </p>
            </div>
          </div>
          <Chip variant="caption" color="lime">
            Direct ATS
          </Chip>
        </div>

        <CompatibilityRating
          score={effectiveFit}
          label="Fit"
          variant="compact"
          size="sm"
        />

        <div className="flex items-center justify-between text-[11px] text-text-secondary pt-0.5">
          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
            <Target size={11} weight="bold" /> Strong match
          </span>
          <span>Remote</span>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   CARD 3 UI: Aligned Pipeline & Loop Prep Sheet (zero clipping on mobile/desktop)
   ───────────────────────────────────────────────────────────────────────────── */
function InterviewPrepVisual() {
  const shouldReduceMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.35 });
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || shouldReduceMotion || !inView) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1 });
      tl.call(() => setActiveIdx(0))
        .to({}, { duration: 1.5 })
        .call(() => setActiveIdx(1))
        .to({}, { duration: 1.5 })
        .call(() => setActiveIdx(2))
        .to({}, { duration: 1.5 });
    }, el);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const rows = [
    {
      title: "Stripe · STAR Behavioral Loop",
      badge: "Interviewing",
      tone: "lime" as const,
      icon: <RiChatCheckLine className="size-3.5 shrink-0 text-[#2D5F8A]" aria-hidden="true" />,
    },
    {
      title: "Linear · Follow-up Tomorrow",
      badge: "Applied",
      tone: "blue" as const,
      icon: <RiTimeLine className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />,
    },
    {
      title: "LinkedIn Studio · 84 / 100",
      badge: "Ready",
      tone: "soft" as const,
      icon: <RiSparklingLine className="size-3.5 shrink-0 text-emerald-700" aria-hidden="true" />,
    },
    {
      title: "Vercel · 4-Axis Answer Critique",
      badge: "Preview",
      tone: "soft" as const,
      icon: <Sparkle size={13} weight="fill" className="shrink-0 text-[#2D5F8A]" />,
    },
  ];

  return (
    <div ref={rootRef} className="w-full flex flex-col justify-end select-none">
      <div className="w-full rounded-2xl bg-background-primary-default border border-border-button-default shadow-xl shadow-[#16213A]/10 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-text-secondary border-b border-separator-border pb-2 px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <RiKanbanView className="size-3.5 text-[#2D5F8A] shrink-0" aria-hidden="true" />
            <span className="truncate">Pipeline CRM &amp; Prep</span>
          </div>
          <AgentThinking variant="spin" tone="accent" label="Synced" showTimer={false} shimmer={false} />
        </div>

        <div className="space-y-1 text-[11px]">
          {rows.map((row, idx) => (
            <div
              key={row.title}
              className={cx(
                "flex items-center justify-between gap-2 p-1.5 rounded-lg transition-colors duration-200",
                !shouldReduceMotion && activeIdx === idx
                  ? "bg-background-secondary-default"
                  : "bg-transparent"
              )}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {row.icon}
                <span className="truncate text-text-primary font-medium">{row.title}</span>
              </div>
              <Chip variant="caption" color={row.tone}>
                {row.badge}
              </Chip>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   MAIN FEATURES SECTION
   ───────────────────────────────────────────────────────────────────────────── */
export function Features() {
  const headerRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.52,
    start: "top 90%",
  });
  const gridRef = useGsapReveal<HTMLDivElement>({
    preset: "stagger-grid",
    staggerSelector: ".features-card",
    staggerAmount: 0.08,
    duration: 0.56,
    start: "top 88%",
  });

  return (
    <section id="features" className="py-14 sm:py-24 bg-white border-b border-[#E5E1D8]/60 relative overflow-hidden">
      <div className="hidden sm:block absolute -top-16 -right-20 md:right-[-2%] w-[540px] md:w-[660px] pointer-events-none select-none z-0 opacity-75">
        <Image
          src="/assets/cloud-1.png"
          alt=""
          width={1082}
          height={542}
          className="w-full h-auto object-contain"
        />
      </div>

      <div className="max-w-[1140px] mx-auto px-4 sm:px-6 relative z-10">
        {/* Section Header */}
        <div ref={headerRef} className="text-center mb-10 sm:mb-16">
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A] inline-block px-3 py-1 rounded-full bg-[#FAF7F0] border border-[#E5E1D8] mb-4">
            Core features
          </span>
          <h2
            className="text-3xl sm:text-5xl font-bold text-[#16213A] leading-[1.12] tracking-[-0.02em]"
            style={{ textWrap: "balance" }}
          >
            Everything you need. <span className="font-serif italic font-normal text-[#2D5F8A]">Nothing you don&apos;t.</span>
          </h2>
          <p className="text-sm sm:text-base text-[#5B6478] mt-3.5 max-w-xl mx-auto leading-relaxed">
            Tailor your resume, discover direct-match roles across top companies, and walk into every interview prepared.
          </p>
        </div>

        {/* 3-Card Grid — flex-col min-h on mobile so text never clips or overflows */}
        <div ref={gridRef} className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
          {/* CARD 1 — Pastel Periwinkle Blue */}
          <div
            id="resume-tailor"
            className="features-card group relative scroll-mt-24 min-h-[390px] sm:min-h-[450px] rounded-[28px] overflow-hidden border border-[#CADBF0] bg-gradient-to-b from-[#C4D8F3] via-[#D3E3F7] to-[#E3EEFA] p-5 pt-7 sm:p-6 sm:pt-8 flex flex-col justify-between gap-6 shadow-xs hover:shadow-lg hover:-translate-y-1 transition-[transform,box-shadow] duration-300 ease-out"
          >
            <div className="text-center z-10 px-1 relative">
              <h3 className="text-2xl font-serif font-normal text-[#16213A] leading-tight tracking-tight">
                Resume Tailor
              </h3>
              <p className="text-xs sm:text-sm text-[#3E4F6C] mt-1.5 leading-snug">
                ATS-optimised rewrites tailored for every single role
              </p>
            </div>

            <div className="relative z-10">
              <ResumeTailorVisual />
            </div>
          </div>

          {/* CARD 2 — Sky Blue */}
          <div
            id="role-matching"
            className="features-card group relative scroll-mt-24 min-h-[390px] sm:min-h-[450px] rounded-[28px] overflow-hidden border border-[#BCE1F2] bg-gradient-to-b from-[#BCE0F6] via-[#CEEAF9] to-[#E2F3FC] p-5 pt-7 sm:p-6 sm:pt-8 flex flex-col justify-between gap-6 shadow-xs hover:shadow-lg hover:-translate-y-1 transition-[transform,box-shadow] duration-300 ease-out"
          >
            <div className="text-center z-10 px-1 relative">
              <h3 className="text-2xl font-serif font-normal text-[#16213A] leading-tight tracking-tight">
                Role Matching
              </h3>
              <p className="text-xs sm:text-sm text-[#2C3B53] mt-1.5 leading-snug">
                Live roles ranked by direct fit against your background
              </p>
            </div>

            <div className="relative z-10">
              <JobMatchVisual />
            </div>
          </div>

          {/* CARD 3 — Pastel Mint/Sage Green */}
          <div
            id="interview-prep"
            className="features-card group relative scroll-mt-24 min-h-[390px] sm:min-h-[450px] rounded-[28px] overflow-hidden border border-[#CDE5D4] bg-gradient-to-b from-[#D2EED9] via-[#DFF4E4] to-[#EBF9EF] p-5 pt-7 sm:p-6 sm:pt-8 flex flex-col justify-between gap-6 shadow-xs hover:shadow-lg hover:-translate-y-1 transition-[transform,box-shadow] duration-300 ease-out"
          >
            <div className="text-center z-10 px-1 relative">
              <h3 className="text-2xl font-serif font-normal text-[#16213A] leading-tight tracking-tight">
                Interview Prep
              </h3>
              <p className="text-xs sm:text-sm text-[#334F3C] mt-1.5 leading-snug">
                Structured tracking and role-specific coaching questions
              </p>
            </div>

            <div className="relative z-10">
              <InterviewPrepVisual />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
