"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import gsap from "gsap";
import { useInView, useReducedMotion } from "framer-motion";
import { Check, ArrowUpRight, Quotes } from "@phosphor-icons/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Chip } from "@/components/base/badges/chip";
import { Meter } from "@/components/base/meter/meter";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import { ScoreRing } from "@/features/linkedin/components/ScoreRing";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cx } from "@/utils/cx";

/* ─────────────────────────────────────────────────────────────────────────────
   FLOATING UI CARD 1: Job Discovery Feed Snapshot (GSAP subtle score sweep)
   ───────────────────────────────────────────────────────────────────────────── */
function JobMatchLedger() {
  const shouldReduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const [scores, setScores] = useState<[number, number, number]>([94, 91, 88]);

  useEffect(() => {
    const el = ref.current;
    if (!el || shouldReduceMotion || !inView) return;

    const proxy = { a: 72, b: 68, c: 65 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.5 });
      tl.call(() => setScores([72, 68, 65]))
        .fromTo(
          ".spot-job-row",
          { opacity: 0.55, y: 6 },
          { opacity: 1, y: 0, duration: 0.36, stagger: 0.1, ease: "power2.out" }
        )
        .to(
          proxy,
          {
            a: 94,
            b: 91,
            c: 88,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () =>
              setScores([Math.round(proxy.a), Math.round(proxy.b), Math.round(proxy.c)]),
          },
          "<0.05"
        )
        .to({}, { duration: 2.4 });
    }, el);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectiveScores = shouldReduceMotion ? [94, 91, 88] : scores;

  const jobs = [
    { name: "Stripe", ats: "GREENHOUSE", role: "Staff Product Engineer", comp: "$185k–$215k", freshness: "New · 4h ago" },
    { name: "Linear", ats: "ASHBY", role: "Senior Frontend Engineer", comp: "$170k–$195k", freshness: "1d ago" },
    { name: "Walk Reach", ats: "CAREER PAGE", role: "Full-Stack Web Developer", comp: "Remote · Abuja", freshness: "Direct" },
  ];

  return (
    <div
      ref={ref}
      className="w-full max-w-[420px] rounded-2xl bg-background-primary-default border border-border-button-default p-4 sm:p-6 shadow-2xl shadow-black/25 select-none"
    >
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-separator-border">
        <span className="text-[13px] font-bold text-text-primary tracking-tight">
          Job Discovery Feed
        </span>
        <Chip variant="caption" color="lime">
          Personalized
        </Chip>
      </div>

      <div className="space-y-3">
        {jobs.map((job, idx) => (
          <div
            key={job.name}
            className="spot-job-row space-y-2 rounded-xl border border-border-button-default bg-background-secondary-default p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-text-primary leading-tight truncate">
                  {job.role}
                </p>
                <p className="text-[11px] text-text-secondary font-medium truncate">
                  {job.name} · {job.ats} · {job.comp}
                </p>
              </div>
              <Chip variant="caption" color={job.freshness.startsWith("New") ? "lime" : "soft"}>
                {job.freshness}
              </Chip>
            </div>
            <CompatibilityRating score={effectiveScores[idx]} label="Match" size="sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   FLOATING UI CARD 2: Split-Pane Tailor Studio Snapshot (GSAP meter sweep)
   ───────────────────────────────────────────────────────────────────────────── */
function ResumeOptimizationLedger() {
  const shouldReduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const [kwMatch, setKwMatch] = useState(96);

  useEffect(() => {
    const el = ref.current;
    if (!el || shouldReduceMotion || !inView) return;

    const proxy = { kw: 68 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.4, delay: 0.3 });
      tl.call(() => {
        proxy.kw = 68;
        setKwMatch(68);
      })
        .fromTo(
          ".spot-tailor-new",
          { opacity: 0.45, y: 6 },
          { opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }
        )
        .to(
          proxy,
          {
            kw: 96,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => setKwMatch(Math.round(proxy.kw)),
          },
          "<0.05"
        )
        .to({}, { duration: 2.5 });
    }, el);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectiveKw = shouldReduceMotion ? 96 : kwMatch;

  return (
    <div
      ref={ref}
      className="w-full max-w-[420px] rounded-2xl bg-background-primary-default border border-border-button-default p-4 sm:p-6 shadow-2xl shadow-black/25 select-none space-y-3"
    >
      <div className="flex items-center justify-between pb-2.5 border-b border-separator-border">
        <span className="text-[13px] font-bold text-text-primary tracking-tight">
          Resume Writer · Stripe
        </span>
        <Chip variant="caption" color={effectiveKw >= 90 ? "lime" : "blue"}>
          {effectiveKw} / 100 ATS
        </Chip>
      </div>

      <div className="space-y-2">
        <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-2.5">
          <span className="block text-[9.5px] font-semibold uppercase tracking-wider text-text-tertiary">
            Original bullet
          </span>
          <p className="text-[11px] text-text-tertiary line-through">
            Built internal billing dashboard for enterprise teams.
          </p>
        </div>

        <div className="spot-tailor-new rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
          <span className="block text-[9.5px] font-semibold uppercase tracking-wider text-emerald-800">
            3-Pass Tailored Bullet
          </span>
          <p className="text-[11px] font-medium text-text-primary leading-snug">
            Architected TypeScript billing workflows, cutting p95 latency 38% across 12k+ enterprise accounts.
          </p>
        </div>
      </div>

      <div className="space-y-2 pt-1">
        <Meter label="JD keyword match" value={effectiveKw} valueLabel={`${effectiveKw}%`} tone="success" size="sm" />
        <Meter label="ATS single-column check" value={100} valueLabel="100%" tone="success" size="sm" />
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   FLOATING UI CARD 3: Pipeline CRM & LinkedIn Studio Snapshot (GSAP ring loop)
   ───────────────────────────────────────────────────────────────────────────── */
function InterviewPrepLedger() {
  const shouldReduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.35 });
  const [ringVal, setRingVal] = useState(84);

  useEffect(() => {
    const el = ref.current;
    if (!el || shouldReduceMotion || !inView) return;

    const proxy = { val: 62 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.5, delay: 0.5 });
      tl.call(() => {
        proxy.val = 62;
        setRingVal(62);
      })
        .fromTo(
          ".spot-prep-row",
          { opacity: 0.5, y: 5 },
          { opacity: 1, y: 0, duration: 0.35, stagger: 0.12, ease: "power2.out" }
        )
        .to(
          proxy,
          {
            val: 84,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => setRingVal(Math.round(proxy.val)),
          },
          "<0.05"
        )
        .to({}, { duration: 2.4 });
    }, el);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectiveRing = shouldReduceMotion ? 84 : ringVal;

  const rows = [
    { title: "Stripe · Staff Product Eng", meta: "Tech loop Thu 10:30 UTC", stage: "Interviewing", tone: "lime" as const },
    { title: "Linear · Senior Frontend", meta: "Follow-up due tomorrow", stage: "Applied", tone: "blue" as const },
    { title: "STAR Behavioral Critique", meta: "4-axis rubric · Ready", stage: "Ready", tone: "soft" as const },
  ];

  return (
    <div
      ref={ref}
      className="w-full max-w-[420px] rounded-2xl bg-background-primary-default border border-border-button-default p-4 sm:p-6 shadow-2xl shadow-black/25 select-none space-y-3"
    >
      <div className="flex items-center justify-between pb-2.5 border-b border-separator-border">
        <div className="flex items-center gap-3">
          <ScoreRing value={effectiveRing} max={100} size="sm" />
          <div>
            <span className="block text-[13px] font-bold text-text-primary tracking-tight">
              Pipeline &amp; Readiness
            </span>
            <span className="text-[10.5px] text-text-secondary tabular-nums">
              LinkedIn {effectiveRing}/100 · 3 active loops
            </span>
          </div>
        </div>
        <Chip variant="caption" color="lime">
          Live CRM
        </Chip>
      </div>

      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={row.title}
            className="spot-prep-row flex items-center justify-between gap-2 rounded-xl border border-border-button-default bg-background-secondary-default p-2.5"
          >
            <div className="min-w-0">
              <p className="text-[11.5px] font-bold text-text-primary truncate leading-tight">
                {row.title}
              </p>
              <p className="text-[10px] text-text-secondary font-medium truncate">
                {row.meta}
              </p>
            </div>
            <Chip variant="caption" color={row.tone}>
              {row.stage}
            </Chip>
          </div>
        ))}
      </div>

      <div className="pt-0.5">
        <AgentThinking variant="spin" tone="accent" label="Prep rubric synced" showTimer={false} shimmer={false} />
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   SPOTLIGHT DATA DEFINITIONS
   ───────────────────────────────────────────────────────────────────────────── */
const spotlights = [
  {
    tag: "JOB MATCHING & ATTRIBUTION",
    title: "See where every matched role actually goes.",
    desc: "Direct ATS board ingestion and career-page discovery bypasses expired listings and ghost jobs — so every match points to an active hiring portal.",
    bullets: [
      "Direct sync from ATS boards & company career portals",
      "Transparent 4-factor resume similarity breakdown",
      "Compensation bands & location-aware remote filtering",
      "Fresh role discovery the moment new openings go live",
    ],
    buttonText: "See It In Action",
    quote: {
      text: "I had 12 relevant matches waiting for me within minutes of uploading my resume. I'd spent 3 weeks manually searching before.",
      name: "Tobi A.",
      role: "Software Engineer, Abuja",
    },
    natureImage: "/assets/nature-1.jpg",
    ui: <JobMatchLedger />,
    imageRight: true,
  },
  {
    tag: "RESUME OPTIMIZATION",
    title: "Tailored rewrites that match the recruiter's rubric.",
    desc: "Grounded, ATS-safe bullet rewrites built strictly from your verified experience — zero fabricated metrics, clean single-column exports.",
    bullets: [
      "ATS keyword gap analysis with 3-pass bullet diff",
      "Strict anti-hallucination guardrails on every fact",
      "Executive cover letters tailored to company context",
      "Clean PDF & DOCX exports ready for immediate submit",
    ],
    buttonText: "Optimize Resume",
    quote: {
      text: "The before/after was night and day. My tailored resume landed me three callbacks in the same week.",
      name: "Sarah M.",
      role: "Product Manager, London",
    },
    natureImage: "/assets/nature-2.jpg",
    ui: <ResumeOptimizationLedger />,
    imageRight: false,
  },
  {
    tag: "INTERVIEW INTELLIGENCE",
    title: "Prep flows directly to what converts.",
    desc: "Once you apply, track follow-ups in one CRM pipeline, polish your LinkedIn headline, and rehearse STAR drills grounded in the exact role.",
    bullets: [
      "Role-specific behavioral & technical STAR prompts",
      "4-axis answer critique grounded in your resume",
      "Kanban application tracker with follow-up drafting",
      "LinkedIn headline & fold readiness scoring",
    ],
    buttonText: "Explore Interview Prep",
    quote: {
      text: "Three of the behavioral questions it gave me came up almost word-for-word in my final round. I was prepared. They noticed.",
      name: "David K.",
      role: "Marketing Director, Remote",
    },
    natureImage: "/assets/nature-3.jpg",
    ui: <InterviewPrepLedger />,
    imageRight: true,
  },
];

/* ─────────────────────────────────────────────────────────────────────────────
   SPOTLIGHT ROW — restrained GPU-friendly reveal + integrated quote
   ───────────────────────────────────────────────────────────────────────────── */
function SpotlightRow({ spot }: { spot: (typeof spotlights)[number] }) {
  const rowRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.55,
    start: "top 88%",
  });

  return (
    <div
      ref={rowRef}
      className={cx(
        "flex flex-col gap-8 lg:gap-14 items-center",
        spot.imageRight ? "lg:flex-row" : "lg:flex-row-reverse"
      )}
    >
      {/* Content Column */}
      <div className="flex-1 w-full max-w-lg space-y-6">
        <div>
          <span className="font-mono text-xs uppercase tracking-[0.12em] text-[#2D5F8A] mb-3 block font-semibold">
            {spot.tag}
          </span>

          <h3
            className="text-3xl sm:text-5xl font-serif font-normal text-[#16213A] leading-[1.1] mb-4 tracking-[-0.02em]"
            style={{ textWrap: "balance" }}
          >
            {spot.title}
          </h3>

          <p className="text-sm sm:text-base text-[#5B6478] leading-relaxed mb-6">
            {spot.desc}
          </p>

          <ul className="space-y-2.5 mb-7 text-sm text-[#16213A] font-medium">
            {spot.bullets.map((b) => (
              <li key={b} className="flex items-start gap-2.5">
                <Check size={16} weight="bold" className="text-emerald-600 shrink-0 mt-0.5" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          <Link
            href="#product-preview"
            className="inline-flex min-h-11 w-full sm:w-auto items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#16213A] text-white text-sm font-semibold hover:bg-[#0D1527] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A] focus-visible:ring-offset-2 transition-[background-color,transform] duration-150 shadow-sm"
          >
            <span>{spot.buttonText}</span>
            <ArrowUpRight size={14} weight="bold" />
          </Link>
        </div>

        {/* Inline Testimonial Quote Pill */}
        <div className="p-4 rounded-2xl bg-white border border-[#E5E1D8] shadow-xs flex items-start gap-3">
          <div className="w-8 h-8 rounded-full bg-[#FAF7F0] border border-[#E5E1D8] flex items-center justify-center text-[#2D5F8A] shrink-0 mt-0.5">
            <Quotes size={14} weight="fill" />
          </div>
          <div className="text-xs sm:text-sm leading-relaxed">
            <p className="text-[#16213A] italic mb-1">&ldquo;{spot.quote.text}&rdquo;</p>
            <p className="font-bold text-[#16213A] text-xs">
              {spot.quote.name}{" "}
              <span className="font-normal text-[#5B6478]">— {spot.quote.role}</span>
            </p>
          </div>
        </div>
      </div>

      {/* Visual Canvas Column — flex height on mobile so text never clips */}
      <div className="flex-1 w-full">
        <div className="group relative min-h-[300px] sm:h-[470px] w-full rounded-2xl sm:rounded-[28px] overflow-hidden border border-[#E5E1D8] shadow-md flex items-center justify-center p-3.5 sm:p-7">
          <Image
            src={spot.natureImage}
            alt=""
            fill
            className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
            sizes="(max-width: 768px) 100vw, 50vw"
          />

          <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-black/10 to-transparent pointer-events-none" />

          <div className="relative z-10 w-full flex justify-center">
            {spot.ui}
          </div>
        </div>
      </div>
    </div>
  );
}

export function FeatureSpotlight() {
  return (
    <section className="py-14 sm:py-24 bg-[#FAF7F0] border-b border-[#E5E1D8]/60 relative overflow-hidden">
      <div className="max-w-[1140px] mx-auto px-4 sm:px-6 space-y-12 sm:space-y-24">
        {spotlights.map((spot) => (
          <SpotlightRow key={spot.tag} spot={spot} />
        ))}
      </div>
    </section>
  );
}
