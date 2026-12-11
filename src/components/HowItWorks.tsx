"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import gsap from "gsap";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import {
  FilePdf,
  CheckCircle,
  CalendarBlank,
  PaperPlaneTilt,
  Check,
  TrendUp,
  Brain,
} from "@phosphor-icons/react";
import {
  RiFilePdf2Line,
  RiRefreshLine,
  RiSparklingLine,
  RiUploadCloud2Line,
} from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Chip } from "@/components/base/badges/chip";
import { FileUpload, formatFileSize } from "@/components/base/file-upload/file-upload";
import { ProgressBar } from "@/components/base/progress/progress";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cx } from "@/utils/cx";

type AutoDemoPhase = "idle" | "uploading" | "uploaded" | "extracting" | "revealed";

function ringPath(width: number, height: number, inset: number, radius: number) {
  const x0 = inset;
  const y0 = inset;
  const x1 = width - inset;
  const y1 = height - inset;
  const arc = (endX: number, endY: number) =>
    `A ${radius} ${radius} 0 0 1 ${endX} ${endY}`;

  return [
    `M ${width / 2} ${y0}`,
    `H ${x1 - radius}`,
    arc(x1, y0 + radius),
    `V ${y1 - radius}`,
    arc(x1 - radius, y1),
    `H ${x0 + radius}`,
    arc(x0, y1 - radius),
    `V ${y0 + radius}`,
    arc(x0 + radius, y0),
    "Z",
  ].join(" ");
}

function Step01UploadCard() {
  const shouldReduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const dropzoneBoxRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, { amount: 0.35 });

  const [manualMode, setManualMode] = useState(false);
  const [manualFile, setManualFile] = useState<{ name: string; size: string } | null>(null);
  const [phase, setPhase] = useState<AutoDemoPhase>("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [atsScore, setAtsScore] = useState(0);
  const [box, setBox] = useState({ width: 260, height: 156 });

  useEffect(() => {
    const el = dropzoneBoxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setBox({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [phase, manualMode]);

  useEffect(() => {
    if (shouldReduceMotion || manualMode || !inView) return;

    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const schedule = (fn: () => void, ms: number) => {
      const id = setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timers.push(id);
    };

    const runCycle = () => {
      setPhase("idle");
      setUploadProgress(0);
      setAtsScore(0);

      schedule(() => {
        setPhase("uploading");
        let p = 0;
        const stepUpload = () => {
          p = Math.min(100, p + 6);
          setUploadProgress(p);
          if (p < 100) {
            schedule(stepUpload, 65);
          } else {
            setPhase("uploaded");
            schedule(() => {
              setPhase("extracting");
              schedule(() => {
                setPhase("revealed");
                schedule(() => setAtsScore(88), 120);
                schedule(runCycle, 3400);
              }, 1400);
            }, 900);
          }
        };
        schedule(stepUpload, 160);
      }, 1100);
    };

    runCycle();

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [shouldReduceMotion, manualMode, inView]);

  const effectivePhase: AutoDemoPhase = shouldReduceMotion ? "revealed" : phase;
  const effectiveScore = shouldReduceMotion ? 88 : atsScore;

  if (manualMode) {
    return (
      <div ref={containerRef} className="w-full min-h-[268px] flex flex-col justify-center space-y-2.5">
        {!manualFile ? (
          <>
            <FileUpload
              allowedExtensions={["pdf", "docx", "txt"]}
              maxBytes={10 * 1024 * 1024}
              className="h-[164px] px-3"
              renderFileIcon={() => (
                <RiFilePdf2Line className="size-6 shrink-0 text-accent-500" aria-hidden="true" />
              )}
              onUploadComplete={(file) =>
                setManualFile({ name: file.name, size: formatFileSize(file.size) })
              }
            />
            <button
              type="button"
              onClick={() => {
                setManualMode(false);
                setManualFile(null);
              }}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 text-[11px] font-semibold text-[#2D5F8A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring rounded"
            >
              <RiRefreshLine className="size-3.5" aria-hidden="true" />
              Replay auto preview
            </button>
          </>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background-secondary-default border border-border-button-default">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-red-50 text-red-600 border border-red-200/60 flex items-center justify-center shrink-0">
                  <FilePdf size={16} weight="fill" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11.5px] font-bold text-text-primary truncate leading-tight">
                    {manualFile.name}
                  </p>
                  <p className="text-[10px] text-text-secondary font-medium">
                    {manualFile.size} · Parsed
                  </p>
                </div>
              </div>
              <Chip variant="caption" color="lime">
                Extracted
              </Chip>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-background-primary-default border border-border-button-default space-y-1.5">
              <ProgressBar label="ATS Readability" value={88} size="sm" />
              <AgentThinking
                variant="wave"
                tone="accent"
                label="Skills & metrics ready"
                showTimer={false}
                shimmer={false}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setManualFile(null);
                setManualMode(false);
              }}
              className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 text-[11px] font-semibold text-[#2D5F8A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring rounded"
            >
              <RiRefreshLine className="size-3.5" aria-hidden="true" />
              Replay preview
            </button>
          </div>
        )}
      </div>
    );
  }

  const busy = effectivePhase === "uploading" || effectivePhase === "uploaded";
  const progressPath = ringPath(box.width, box.height, 1, 15);

  return (
    <div ref={containerRef} className="w-full min-h-[268px] flex flex-col justify-center">
      <AnimatePresence mode="wait">
        {(effectivePhase === "idle" ||
          effectivePhase === "uploading" ||
          effectivePhase === "uploaded") && (
          <motion.div
            key="auto-upload-stage"
            initial={shouldReduceMotion ? false : { opacity: 0.6, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0.4, y: -3 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="w-full space-y-3"
          >
            {/* Self-animating BoardUI FileUpload visual matching BoardUI preview */}
            <div
              ref={dropzoneBoxRef}
              onClick={() => setManualMode(true)}
              role="button"
              tabIndex={0}
              aria-label="Try uploading your own resume"
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setManualMode(true);
                }
              }}
              className={cx(
                "group relative flex h-[156px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl px-3 select-none transition-colors duration-300",
                busy ? "bg-background-primary-default" : "bg-background-secondary-default",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              )}
            >
              {/* Dashed idle border */}
              <div
                aria-hidden
                className={cx(
                  "pointer-events-none absolute inset-0 rounded-2xl border-2 border-dashed border-border-checkbox-default transition-opacity duration-300",
                  busy ? "opacity-0" : "opacity-100"
                )}
              />

              {/* Perimeter progress SVG ring */}
              <svg
                aria-hidden
                viewBox={`0 0 ${box.width} ${box.height}`}
                preserveAspectRatio="none"
                className={cx(
                  "pointer-events-none absolute inset-0 size-full transition-opacity duration-300",
                  busy ? "opacity-100" : "opacity-0"
                )}
              >
                <rect
                  x={1}
                  y={1}
                  width={box.width - 2}
                  height={box.height - 2}
                  rx={15}
                  fill="none"
                  stroke="var(--color-border-button-default)"
                  strokeWidth={2}
                />
                <path
                  d={progressPath}
                  fill="none"
                  stroke="var(--color-accent-400)"
                  strokeWidth={2}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={`${busy ? (uploadProgress >= 100 ? 102 : uploadProgress) : 0} 200`}
                  className="transition-[stroke-dasharray] duration-75 ease-linear"
                />
              </svg>

              {/* Floating percentage badge */}
              <div
                aria-hidden
                className={cx(
                  "absolute -top-[9.5px] left-1/2 -translate-x-1/2 rounded-md bg-accent-400 px-1.5 py-0.5 text-caption-1-medium text-white tabular-nums transition-all duration-200",
                  busy ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
                )}
              >
                {uploadProgress}%
              </div>

              {/* Idle content vs Busy content */}
              {!busy ? (
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <span className="flex size-10 items-center justify-center rounded-full bg-file-upload-icon-background p-2.5">
                    <RiUploadCloud2Line
                      className="size-5 text-file-upload-icon-foreground"
                      aria-hidden="true"
                    />
                  </span>
                  <div className="space-y-1">
                    <p className="text-body-2-medium text-text-secondary">
                      Drag and drop or <span className="text-accent-500">select</span>
                    </p>
                    <p className="text-caption-1-regular text-text-tertiary">
                      PDF, DOCX, TXT (max 10 MB)
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-center">
                  <span className="flex size-10 items-center justify-center rounded-full border border-border-button-default bg-background-primary-default p-2">
                    <RiFilePdf2Line className="size-5 text-accent-500" aria-hidden="true" />
                  </span>
                  <p className="mt-1 text-body-2-medium text-text-primary">
                    alex_carter_cv.pdf
                  </p>
                  <p className="text-caption-1-regular text-text-secondary">
                    {effectivePhase === "uploaded"
                      ? "Uploaded successfully!"
                      : "Uploading 184 KB..."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-border-button-default bg-background-secondary-default px-3 py-2 text-[10.5px]">
              <span className="font-medium text-text-secondary">
                {busy ? "Verifying document..." : "ATS Readability & Skills"}
              </span>
              <Chip variant="caption" color={busy ? "blue" : "soft"}>
                {busy ? `${uploadProgress}%` : "Auto-preview"}
              </Chip>
            </div>
          </motion.div>
        )}

        {effectivePhase === "extracting" && (
          <motion.div
            key="auto-extract-stage"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-body-2-medium text-text-primary">
                alex_carter_cv.pdf
              </span>
              <Chip variant="caption" color="blue">
                Parsing
              </Chip>
            </div>
            <AgentThinking
              variant="wave"
              tone="accent"
              label="Extracting skills & metrics"
              showTimer={false}
            />
            <ProgressBar
              isIndeterminate
              aria-label="Extracting resume skills and readability"
              size="md"
            />
            <p className="text-caption-1-regular text-text-secondary">
              Structuring roles, verifying skills, and scoring ATS readability…
            </p>
          </motion.div>
        )}

        {effectivePhase === "revealed" && (
          <motion.div
            key="auto-revealed-stage"
            initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background-secondary-default border border-border-button-default">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-red-50 text-red-600 border border-red-200/60 flex items-center justify-center shrink-0">
                  <FilePdf size={16} weight="fill" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11.5px] font-bold text-text-primary truncate leading-tight">
                    alex_carter_cv.pdf
                  </p>
                  <p className="text-[10px] text-text-secondary font-medium">
                    184 KB · Parsed
                  </p>
                </div>
              </div>
              <Chip variant="caption" color="lime">
                Extracted
              </Chip>
            </div>

            <div className="p-2.5 rounded-xl bg-background-secondary-default border border-border-button-default space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                  Confirmed Skills (18)
                </span>
                <button
                  type="button"
                  onClick={() => setManualMode(true)}
                  className="text-[10px] font-semibold text-[#2D5F8A] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring rounded"
                >
                  Try yours
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {["TypeScript", "React", "Distributed Systems", "PostgreSQL"].map((skill) => (
                  <Chip key={skill} variant="caption" color="soft">
                    {skill}
                  </Chip>
                ))}
              </div>
            </div>

            <div className="px-2.5 py-2 rounded-xl bg-background-primary-default border border-border-button-default space-y-1.5">
              <ProgressBar
                label="ATS Readability"
                value={effectiveScore}
                size="sm"
              />
              <AgentThinking
                variant="wave"
                tone="accent"
                label="Skills & metrics extracted"
                showTimer={false}
                shimmer={false}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Step02DiscoverCard() {
  const shouldReduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, { amount: 0.35 });

  const [phase, setPhase] = useState<"scanning" | "scoring" | "matched">("matched");
  const [scores, setScores] = useState<[number, number]>([94, 91]);
  const [expandedRole, setExpandedRole] = useState<string | null>(null);

  useEffect(() => {
    if (shouldReduceMotion || !inView) return;

    const root = containerRef.current;
    if (!root) return;

    const proxy = { s1: 0, s2: 0 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 1.6, delay: 0.35 });

      tl.call(() => {
        setPhase("scanning");
        setScores([0, 0]);
        setExpandedRole(null);
      })
        .set(".step02-job-card", { opacity: 0, y: 12 })
        .to({}, { duration: 1.25 })
        .call(() => setPhase("scoring"))
        .to(".step02-job-card", {
          opacity: 1,
          y: 0,
          duration: 0.42,
          stagger: 0.16,
          ease: "power3.out",
        })
        .to(
          proxy,
          {
            s1: 94,
            s2: 91,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => setScores([Math.round(proxy.s1), Math.round(proxy.s2)]),
          },
          "<0.1"
        )
        .call(() => setPhase("matched"))
        .fromTo(
          ".step02-top-match",
          { boxShadow: "0 0 0 0 rgba(45,95,138,0)" },
          {
            boxShadow: "0 0 0 2px rgba(45,95,138,0.28)",
            duration: 0.45,
            yoyo: true,
            repeat: 1,
            ease: "sine.inOut",
          }
        )
        .to({}, { duration: 2.6 });
    }, root);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectivePhase = shouldReduceMotion ? "matched" : phase;
  const effectiveScores: [number, number] = shouldReduceMotion ? [94, 91] : scores;

  const roles = [
    {
      role: "Staff Product Engineer",
      co: "Stripe",
      ats: "GREENHOUSE",
      monogram: "ST",
      salary: "$185k–$215k · Remote",
      freshness: "New · 4h ago",
      breakdown: "Skills 96% · Exp 93% · Remote Match",
    },
    {
      role: "Senior Frontend Engineer",
      co: "Linear",
      ats: "ASHBY",
      monogram: "LN",
      salary: "$170k–$195k · Remote",
      freshness: "1d ago",
      breakdown: "Skills 92% · TypeScript · Exact Stack",
    },
  ];

  return (
    <div ref={containerRef} className="w-full min-h-[268px] flex flex-col justify-center space-y-2">
      <div className="flex items-center justify-between pb-0.5 px-1">
        <span className="text-[11px] font-bold text-text-primary flex items-center gap-1.5">
          <TrendUp size={13} weight="bold" className="text-[#2D5F8A]" />
          Job Discovery
        </span>
        <Chip
          variant="caption"
          color={effectivePhase === "matched" ? "lime" : "blue"}
        >
          {effectivePhase === "scanning"
            ? "Scanning ATS…"
            : effectivePhase === "scoring"
              ? "Ranking fit…"
              : "Personalized"}
        </Chip>
      </div>

      {effectivePhase === "scanning" ? (
        <div className="rounded-xl border border-border-button-default bg-background-secondary-default p-3.5 space-y-2.5">
          <AgentThinking
            variant="wave"
            tone="accent"
            label="Scanning ATS & career pages"
            showTimer={false}
          />
          <ProgressBar
            isIndeterminate
            aria-label="Scanning live ATS and career portals"
            size="sm"
          />
          <p className="text-[11px] text-text-secondary">
            Deduplicating roles and scoring fit against your verified resume…
          </p>
        </div>
      ) : null}

      <div className={cx("space-y-2", effectivePhase === "scanning" && "hidden")}>
        {roles.map((job, idx) => {
          const isOpen = expandedRole === job.co;
          return (
            <button
              key={job.co}
              type="button"
              onClick={() => setExpandedRole(isOpen ? null : job.co)}
              className={cx(
                "step02-job-card w-full text-left space-y-2 p-2.5 rounded-xl bg-background-primary-default border border-border-button-default shadow-2xs transition-colors hover:bg-background-secondary-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                idx === 0 && "step02-top-match"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-6 h-6 rounded-lg bg-[#16213A] text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                    {job.monogram}
                  </div>
                  <div className="truncate">
                    <p className="text-xs font-bold text-text-primary truncate leading-tight">
                      {job.role}
                    </p>
                    <p className="text-[10.5px] text-text-secondary truncate">
                      {job.co} · {job.ats} · {job.salary}
                    </p>
                  </div>
                </div>
                <Chip variant="caption" color="soft">
                  {job.freshness}
                </Chip>
              </div>
              <CompatibilityRating
                score={effectiveScores[idx]}
                label="Match"
                size="sm"
              />
              {isOpen && (
                <p className="text-[10.5px] font-medium text-[#2D5F8A] pt-0.5">
                  {job.breakdown}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Step03TailorCard() {
  const shouldReduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, { amount: 0.35 });

  const [phase, setPhase] = useState<"analyzing" | "rewriting" | "ready">("ready");
  const [matchPct, setMatchPct] = useState(96);
  const [activeDoc, setActiveDoc] = useState<"resume" | "cover">("resume");

  useEffect(() => {
    if (shouldReduceMotion || !inView) return;

    const root = containerRef.current;
    if (!root) return;

    const proxy = { pct: 64 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 1.7, delay: 0.7 });

      tl.call(() => {
        setPhase("analyzing");
        setActiveDoc("resume");
        proxy.pct = 64;
        setMatchPct(64);
      })
        .set(".step03-kw-chip", { opacity: 0, scale: 0.88 })
        .set(".step03-new-bullet", { opacity: 0, y: 6 })
        .to(proxy, {
          pct: 76,
          duration: 1.0,
          ease: "power1.out",
          onUpdate: () => setMatchPct(Math.round(proxy.pct)),
        })
        .call(() => setPhase("rewriting"))
        .to(".step03-kw-chip", {
          opacity: 1,
          scale: 1,
          duration: 0.28,
          stagger: 0.12,
          ease: "back.out(1.6)",
        })
        .to(".step03-new-bullet", {
          opacity: 1,
          y: 0,
          duration: 0.4,
          ease: "power3.out",
        })
        .to(
          proxy,
          {
            pct: 96,
            duration: 0.85,
            ease: "power2.out",
            onUpdate: () => setMatchPct(Math.round(proxy.pct)),
          },
          "<"
        )
        .call(() => setPhase("ready"))
        .to({}, { duration: 2.8 });
    }, root);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectivePhase = shouldReduceMotion ? "ready" : phase;
  const effectivePct = shouldReduceMotion ? 96 : matchPct;

  return (
    <div ref={containerRef} className="w-full min-h-[268px] flex flex-col justify-center space-y-2 relative">
      <div className="p-2.5 rounded-xl bg-background-primary-default border border-border-button-default shadow-xs space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveDoc("resume")}
              className={cx(
                "min-h-8 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                activeDoc === "resume"
                  ? "bg-[#16213A] text-white"
                  : "bg-background-secondary-default text-text-secondary hover:text-text-primary"
              )}
            >
              Tailored Resume
            </button>
            <button
              type="button"
              onClick={() => setActiveDoc("cover")}
              className={cx(
                "min-h-8 px-2.5 py-1 rounded-lg text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                activeDoc === "cover"
                  ? "bg-[#16213A] text-white"
                  : "bg-background-secondary-default text-text-secondary hover:text-text-primary"
              )}
            >
              Cover Letter
            </button>
          </div>
          <Chip variant="caption" color={effectivePhase === "ready" ? "lime" : "blue"}>
            {effectivePct} / 100
          </Chip>
        </div>

        {activeDoc === "resume" ? (
          <div className="rounded-lg bg-background-secondary-default p-2.5 border border-border-button-default space-y-1.5">
            <p
              className={cx(
                "text-[10.5px] truncate transition-colors",
                effectivePhase === "analyzing"
                  ? "text-text-secondary font-medium"
                  : "text-text-tertiary line-through"
              )}
            >
              Built internal billing dashboard for enterprise teams.
            </p>
            <p
              className={cx(
                "step03-new-bullet text-[11px] font-semibold text-text-primary leading-snug",
                effectivePhase === "analyzing" && "opacity-0"
              )}
            >
              Architected TypeScript billing workflows, cutting p95 latency 38% across 12k+ accounts.
            </p>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {["TypeScript", "p95 latency", "12k+ accounts"].map((kw) => (
                <span
                  key={kw}
                  className={cx(
                    "step03-kw-chip rounded-md bg-background-primary-default border border-border-button-default px-1.5 py-0.5 text-[10px] font-semibold text-[#2D5F8A]",
                    effectivePhase === "analyzing" && "opacity-0"
                  )}
                >
                  + {kw}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-background-secondary-default p-2.5 border border-border-button-default space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#2D5F8A]">
              Grounded Hook
            </p>
            <p className="text-[11px] font-medium text-text-primary leading-snug">
              “Having led TypeScript billing reliability for 12k+ enterprise accounts, I’m excited to help Stripe scale low-latency checkout flows.”
            </p>
          </div>
        )}
      </div>

      <div className="p-2.5 rounded-xl bg-background-primary-default border border-border-button-default shadow-xs space-y-2">
        <ProgressBar
          label="JD Keyword Match"
          value={effectivePct}
          size="sm"
        />
        <div className="flex items-center justify-between text-[10px] pt-0.5">
          <AgentThinking
            variant="stars"
            tone="accent"
            label={
              effectivePhase === "analyzing"
                ? "Mapping JD gaps…"
                : effectivePhase === "rewriting"
                  ? "3-pass ATS tailor…"
                  : "ATS pack ready"
            }
            showTimer={false}
            shimmer={effectivePhase !== "ready"}
          />
          <span className="text-emerald-700 font-bold flex items-center gap-0.5">
            <Check size={10} weight="bold" /> PDF &amp; DOCX
          </span>
        </div>
      </div>
    </div>
  );
}

function Step04TrackCard() {
  const shouldReduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, { amount: 0.35 });

  const [phase, setPhase] = useState<"pipeline" | "updating" | "ready">("ready");
  const [prepScore, setPrepScore] = useState(84);
  const [activeTip, setActiveTip] = useState<string | null>(null);

  useEffect(() => {
    if (shouldReduceMotion || !inView) return;

    const root = containerRef.current;
    if (!root) return;

    const proxy = { score: 62 };
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 1.8, delay: 1.05 });

      tl.call(() => {
        setPhase("pipeline");
        setActiveTip(null);
        proxy.score = 62;
        setPrepScore(62);
      })
        .fromTo(
          ".step04-crm-row",
          { opacity: 0.55, x: -6 },
          {
            opacity: 1,
            x: 0,
            duration: 0.35,
            stagger: 0.1,
            ease: "power2.out",
          }
        )
        .to({}, { duration: 1.05 })
        .call(() => setPhase("updating"))
        .to(".step04-linear-row", {
          scale: 1.02,
          duration: 0.22,
          yoyo: true,
          repeat: 1,
          ease: "sine.inOut",
        })
        .to(
          proxy,
          {
            score: 84,
            duration: 0.85,
            ease: "power2.out",
            onUpdate: () => setPrepScore(Math.round(proxy.score)),
          },
          "<"
        )
        .call(() => setPhase("ready"))
        .fromTo(
          ".step04-stripe-row",
          { boxShadow: "0 0 0 0 rgba(16,185,129,0)" },
          {
            boxShadow: "0 0 0 2px rgba(16,185,129,0.28)",
            duration: 0.4,
            yoyo: true,
            repeat: 1,
            ease: "sine.inOut",
          }
        )
        .to({}, { duration: 2.7 });
    }, root);

    return () => ctx.revert();
  }, [shouldReduceMotion, inView]);

  const effectivePhase = shouldReduceMotion ? "ready" : phase;
  const effectivePrep = shouldReduceMotion ? 84 : prepScore;

  return (
    <div ref={containerRef} className="w-full min-h-[268px] flex flex-col justify-center space-y-2">
      <div className="flex items-center justify-between pb-0.5 px-1">
        <span className="text-[11px] font-bold text-text-primary flex items-center gap-1.5">
          <RiSparklingLine className="size-3.5 text-[#2D5F8A]" aria-hidden="true" />
          Pipeline CRM
        </span>
        <Chip variant="caption" color="blue">
          3 Active
        </Chip>
      </div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setActiveTip(activeTip === "linear" ? null : "linear")}
          className="step04-crm-row step04-linear-row w-full text-left flex items-center justify-between p-2 rounded-xl bg-background-primary-default border border-border-button-default shadow-2xs transition-colors hover:bg-background-secondary-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
        >
          <div className="flex items-center gap-2 min-w-0 pr-1">
            <div className="w-6 h-6 rounded-lg bg-[#16213A] text-white flex items-center justify-center text-[9px] font-bold shrink-0">
              LN
            </div>
            <div className="truncate">
              <p className="text-[11px] font-bold text-text-primary truncate leading-tight">
                Senior Frontend · Linear
              </p>
              <p className="text-[10px] text-text-secondary flex items-center gap-1">
                <PaperPlaneTilt size={10} weight="bold" />
                {effectivePhase === "pipeline"
                  ? "Tailored pack ready"
                  : "Follow-up tomorrow"}
              </p>
            </div>
          </div>
          <Chip
            variant="caption"
            color={effectivePhase === "pipeline" ? "soft" : "blue"}
          >
            {effectivePhase === "pipeline" ? "Saved" : "Applied"}
          </Chip>
        </button>

        <button
          type="button"
          onClick={() => setActiveTip(activeTip === "stripe" ? null : "stripe")}
          className="step04-crm-row step04-stripe-row w-full text-left flex items-center justify-between p-2 rounded-xl bg-background-primary-default border border-border-button-default shadow-2xs transition-colors hover:bg-background-secondary-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
        >
          <div className="flex items-center gap-2 min-w-0 pr-1">
            <div className="w-6 h-6 rounded-lg bg-[#16213A] text-white flex items-center justify-center text-[9px] font-bold shrink-0">
              ST
            </div>
            <div className="truncate">
              <p className="text-[11px] font-bold text-text-primary truncate leading-tight">
                Staff Product · Stripe
              </p>
              <p className="text-[10px] text-text-secondary flex items-center gap-1">
                <CalendarBlank size={10} weight="bold" /> Tech loop Thu 10:30
              </p>
            </div>
          </div>
          <Chip variant="caption" color="lime">
            Interviewing
          </Chip>
        </button>

        <button
          type="button"
          onClick={() => setActiveTip(activeTip === "prep" ? null : "prep")}
          className="step04-crm-row w-full text-left flex items-center justify-between p-2 rounded-xl bg-background-primary-default border border-border-button-default shadow-2xs transition-colors hover:bg-background-secondary-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
        >
          <div className="flex items-center gap-2 min-w-0 pr-1">
            <div className="w-6 h-6 rounded-lg bg-background-secondary-default border border-border-button-default flex items-center justify-center text-text-primary shrink-0">
              <Brain size={11} weight="bold" />
            </div>
            <div className="truncate">
              <p className="text-[11px] font-bold text-text-primary truncate leading-tight">
                LinkedIn &amp; STAR Prep
              </p>
              <p className="text-[10px] text-text-secondary tabular-nums">
                {effectivePrep} / 100 Profile Score
              </p>
            </div>
          </div>
          <Chip
            variant="caption"
            color={effectivePhase === "ready" ? "lime" : "soft"}
          >
            {effectivePhase === "ready" ? "Ready" : "Syncing"}
          </Chip>
        </button>
      </div>

      <div className="px-1 pt-0.5 flex items-center justify-between gap-2">
        <AgentThinking
          variant="spin"
          tone="accent"
          label={
            activeTip === "stripe"
              ? "3 STAR drills queued for Stripe"
              : activeTip === "linear"
                ? "Recruiter note drafted"
                : effectivePhase === "updating"
                  ? "Scheduling CRM follow-up…"
                  : "Pipeline & prep synced"
          }
          showTimer={false}
          shimmer={effectivePhase === "updating"}
        />
      </div>
    </div>
  );
}

const steps = [
  {
    num: "01",
    title: "Upload your resume",
    desc: "Drop your existing resume. Our parser extracts your verified skills, experience level, and role trajectory.",
    bgImage: "/assets/bg/download (3).png",
    ui: <Step01UploadCard />,
  },
  {
    num: "02",
    title: "Discover matched jobs",
    desc: "AI ranks live roles across direct company ATS boards matched to your real background — zero spam jobs.",
    bgImage: "/assets/bg/download (4).png",
    ui: <Step02DiscoverCard />,
  },
  {
    num: "03",
    title: "Get your application pack",
    desc: "Generates an ATS-tailored resume, grounded cover letter, and 3-pass bullet diff built around the job description.",
    bgImage: "/assets/bg/download (5).png",
    ui: <Step03TailorCard />,
  },
  {
    num: "04",
    title: "Prep and track",
    desc: "Move applications across your Pipeline CRM, schedule follow-ups, and rehearse role-specific interview loops.",
    bgImage: "/assets/bg/download (6).png",
    ui: <Step04TrackCard />,
  },
];

const MOBILE_STEP_LABELS = ["01 Upload", "02 Match", "03 Tailor", "04 Track"];

export function HowItWorks() {
  const cloudRef = useRef<HTMLDivElement>(null);
  const [mobileStep, setMobileStep] = useState(0);
  const headerRef = useGsapReveal<HTMLDivElement>({
    preset: "fade-up",
    single: true,
    duration: 0.65,
    start: "top 88%",
  });
  const gridRef = useGsapReveal<HTMLDivElement>({
    preset: "stagger-grid",
    staggerSelector: ".howitworks-step",
    staggerAmount: 0.11,
    duration: 0.68,
    start: "top 85%",
  });

  const handleMobileCarouselScroll = () => {
    const el = gridRef.current;
    if (!el || window.innerWidth >= 768) return;
    const cards = Array.from(el.children) as HTMLElement[];
    if (cards.length === 0) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    let closest = 0;
    let bestDist = Infinity;
    cards.forEach((card, idx) => {
      const cardCenter = card.offsetLeft + card.offsetWidth / 2;
      const dist = Math.abs(center - cardCenter);
      if (dist < bestDist) {
        bestDist = dist;
        closest = idx;
      }
    });
    setMobileStep(closest);
  };

  const scrollToStep = (idx: number) => {
    const el = gridRef.current;
    if (!el) return;
    const target = el.children[idx] as HTMLElement | undefined;
    if (!target) return;
    el.scrollTo({
      left: target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2,
      behavior: "smooth",
    });
    setMobileStep(idx);
  };

  useEffect(() => {
    const cloud = cloudRef.current;
    if (!cloud) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.to(cloud, {
        y: -12,
        duration: 4.5,
        repeat: -1,
        yoyo: true,
        ease: "sine.inOut",
      });
    }, cloud);
    return () => ctx.revert();
  }, []);

  return (
    <section id="how-it-works" className="py-14 sm:py-28 bg-[#FAF7F0] border-b border-[#E5E1D8]/60 relative">
      {/* Ambient floating cloud with gentle GSAP drift */}
      <div
        ref={cloudRef}
        className="hidden sm:block absolute -top-16 -right-24 md:-top-12 md:right-[-4%] lg:-top-20 lg:right-[1%] w-[580px] md:w-[720px] lg:w-[860px] pointer-events-none select-none z-10"
      >
        <Image
          src="/assets/cloud-2.png"
          alt=""
          width={1235}
          height={550}
          className="w-full h-auto object-contain opacity-75"
        />
      </div>

      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 relative z-20">
        {/* Split Header */}
        <div ref={headerRef} className="mb-8 sm:mb-16">
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#2D5F8A] inline-block px-3 py-1 rounded-full bg-white border border-[#E5E1D8] mb-4 sm:mb-5">
            How it works
          </span>
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 sm:gap-6">
            <h2
              className="text-3xl sm:text-5xl lg:text-6xl font-bold text-[#16213A] leading-[1.08] tracking-[-0.025em] max-w-2xl"
              style={{ textWrap: "balance" }}
            >
              Great career moves start with{" "}
              <span className="font-serif italic font-normal text-[#2D5F8A]">better tools.</span>
            </h2>
            <p className="text-sm sm:text-lg text-[#5B6478] max-w-md leading-relaxed">
              Hunt Deck understands your profile, uncovers hidden roles, generates tailored application packs, and prepares you to interview — in minutes.
            </p>
          </div>
        </div>

        {/* Mobile Quick-Jump Step Pills (< md) */}
        <div
          className="md:hidden mb-4 flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label="Jump to workflow step"
        >
          {MOBILE_STEP_LABELS.map((label, idx) => {
            const active = mobileStep === idx;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={active}
                onClick={() => scrollToStep(idx)}
                className={cx(
                  "min-h-10 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5F8A]",
                  active
                    ? "border-transparent bg-[#16213A] text-white shadow-xs"
                    : "border-[#E5E1D8] bg-white text-[#5B6478]"
                )}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* 4-Card Swipe Carousel on Mobile (< md) → 2/4-Card Grid on Tablet/Desktop */}
        <div
          ref={gridRef}
          onScroll={handleMobileCarouselScroll}
          className="flex overflow-x-auto snap-x snap-mandatory gap-4 -mx-4 px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:grid-cols-2 lg:grid-cols-4 md:gap-7 md:mx-0 md:px-0 md:pb-0 md:overflow-visible"
        >
          {steps.map((step) => (
            <div
              key={step.num}
              className="howitworks-step group flex flex-col w-[84vw] max-w-[336px] shrink-0 snap-center md:w-auto md:max-w-none"
            >
              {/* [Top Section] Scenic Photographic Container with Floating UI Component */}
              <div className="relative h-[380px] sm:h-[440px] rounded-2xl sm:rounded-3xl overflow-hidden border border-[#E5E1D8] shadow-sm flex items-center justify-center p-3 sm:p-4 bg-[#16213A]/5">
                {/* Background Image */}
                <Image
                  src={step.bgImage}
                  alt={step.title}
                  fill
                  className="object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  sizes="(max-width: 768px) 86vw, (max-width: 1200px) 50vw, 25vw"
                />

                {/* Subtle soft gradient overlay */}
                <div className="absolute inset-0 bg-black/15 group-hover:bg-black/20 transition-colors duration-500" />

                {/* Floating Polished UI Card */}
                <div className="relative z-10 w-full rounded-2xl bg-white/95 backdrop-blur-md border border-[#E5E1D8]/80 shadow-2xl p-3.5 sm:p-4 text-[#16213A]">
                  {step.ui}
                </div>
              </div>

              {/* [Bottom Section] Title and Description Underneath the Image (as in inspo) */}
              <div className="pt-5 flex flex-col flex-1">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-xs font-bold text-[#2D5F8A] font-mono tracking-wider">
                    {step.num}
                  </span>
                  <span className="text-[#E5E1D8]">/</span>
                  <h3 className="text-lg font-bold text-[#16213A] tracking-[-0.015em] leading-snug">
                    {step.title}
                  </h3>
                </div>
                <p className="text-sm text-[#5B6478] leading-relaxed">
                  {step.desc}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Trust statements */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-12 mt-10 sm:mt-16 pt-8 sm:pt-10 border-t border-[#E5E1D8]">
          {[
            { text: "No spam applications", icon: CheckCircle },
            { text: "Tailored, not templated", icon: CheckCircle },
            { text: "Cancel anytime", icon: CheckCircle },
          ].map((item) => {
            const IconComp = item.icon;
            return (
              <span
                key={item.text}
                className="text-sm text-[#16213A] font-semibold flex items-center gap-2"
              >
                <IconComp size={16} weight="fill" className="text-[#2D5F8A]" />
                {item.text}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}

