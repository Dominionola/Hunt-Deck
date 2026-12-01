"use client";

import React, { useMemo, useState } from "react";
import { RiCheckLine, RiCloseLine } from "@remixicon/react";
import { cx } from "@/utils/cx";
import { Chip } from "@/components/base/badges/chip";
import {
  auditLinkedInProfile,
  deriveTargetKeywords,
  type DimensionScore,
  type RawLinkedInProfile,
} from "@/services/linkedin/profileScorer";

/* ── Helpers ──────────────────────────────────────────────────────────── */

function scoreBarClass(score: number): string {
  if (score >= 80) return "bg-chart-2-active";
  if (score >= 60) return "bg-chart-3-active";
  return "bg-chart-1-active";
}

function gradeBadgeClass(grade: DimensionScore["grade"]): string {
  if (grade === "STRONG") return "bg-accent-100 text-accent-900";
  if (grade === "FAIR") return "bg-chart-3 text-text-primary";
  return "bg-chart-1 text-text-primary";
}

/* ── Component ─────────────────────────────────────────────────────────── */

export interface ProfileAuditCardProps {
  profile: RawLinkedInProfile;
  /** Optional explicit target keywords; when omitted they are derived. */
  targetKeywords?: string[];
  /** Real post-optimization score from /api/linkedin/audit (no synthetic +20). */
  afterScore?: number;
}

export function ProfileAuditCard({
  profile,
  targetKeywords,
  afterScore,
}: ProfileAuditCardProps) {
  const [manualOverrides, setManualOverrides] = useState<Record<string, boolean>>({});

  const resolvedKeywords = useMemo(
    () =>
      targetKeywords && targetKeywords.length > 0
        ? targetKeywords
        : deriveTargetKeywords(profile),
    [targetKeywords, profile],
  );

  const audit = useMemo(
    () => auditLinkedInProfile(profile, resolvedKeywords),
    [profile, resolvedKeywords],
  );

  const { dimensions, fold, sectionScores, modChecklist } = audit;
  const resolvedAfterScore = afterScore ?? audit.overallScore;

  const dimensionList: DimensionScore[] = [
    dimensions.headline,
    dimensions.about,
    dimensions.experience,
    dimensions.skills,
    dimensions.completeness,
    dimensions.searchability,
  ];

  const checklistItems = useMemo(
    () =>
      modChecklist.items.map((item) => ({
        ...item,
        passed:
          item.id in manualOverrides ? manualOverrides[item.id] : item.passed,
      })),
    [modChecklist.items, manualOverrides],
  );

  const checklistPassed = checklistItems.filter((item) => item.passed).length;
  const checklistPct = Math.round(
    (checklistPassed / checklistItems.length) * 100,
  );
  const checklistTier =
    checklistPct >= 80
      ? "Recruiter Ready"
      : checklistPct >= 50
        ? "In Progress"
        : "Needs Rework";

  const quickWins =
    audit.quickWins.length > 0 ? audit.quickWins : audit.criticalGaps;

  const fiveSections = [
    { label: "Headline", score: sectionScores.headline },
    { label: "Summary", score: sectionScores.summary },
    { label: "Experience", score: sectionScores.experience },
    { label: "Education", score: sectionScores.education },
    { label: "Other", score: sectionScores.other },
  ];

  return (
    <section className="space-y-6 rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-xs sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title-2-medium text-text-primary">
          Profile Readiness Audit
        </h2>
        <Chip
          variant="caption"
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

      {/* Before / After real score gauge */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-background-secondary-default p-3">
          <p className="mb-2 text-caption-1-semibold uppercase text-text-tertiary">
            Baseline
          </p>
          <div className="h-3 w-full overflow-hidden rounded-full bg-background-tertiary-default">
            <div
              className={cx("h-full rounded-full transition-all", scoreBarClass(audit.overallScore))}
              style={{ width: `${audit.overallScore}%` }}
            />
          </div>
          <p className="mt-2 text-caption-1-semibold text-text-secondary">
            {audit.overallScore}/100
          </p>
        </div>
        <div className="rounded-xl bg-background-secondary-default p-3">
          <p className="mb-2 text-caption-1-semibold uppercase text-text-tertiary">
            With Drafts
          </p>
          <div className="h-3 w-full overflow-hidden rounded-full bg-background-tertiary-default">
            <div
              className={cx("h-full rounded-full transition-all", scoreBarClass(resolvedAfterScore))}
              style={{ width: `${resolvedAfterScore}%` }}
            />
          </div>
          <p className="mt-2 text-caption-1-semibold text-text-secondary">
            {resolvedAfterScore}/100
          </p>
        </div>
      </div>

      {/* Resume Worded-style 5-Section Breakdown (/10) */}
      <div>
        <p className="mb-2 text-caption-1-semibold uppercase text-text-tertiary">
          5-Section Score (out of 10)
        </p>
        <div className="grid grid-cols-5 gap-2">
          {fiveSections.map((sec) => (
            <div
              key={sec.label}
              className="rounded-xl border border-separator-border bg-background-secondary-default p-2.5 text-center"
            >
              <div className="truncate text-[10px] font-bold uppercase text-text-tertiary">
                {sec.label}
              </div>
              <div className="mt-1 text-body-medium text-text-primary">
                {sec.score}/10
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 6-dimension mini-meters */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {dimensionList.map((dim) => (
          <div
            key={dim.name}
            className="space-y-1 rounded-lg border border-border-button-default bg-background-secondary-default p-2.5"
          >
            <div className="truncate text-[10px] font-bold uppercase text-text-tertiary">
              {dim.name}
            </div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-base font-bold text-text-primary">
                {dim.score}
              </span>
              <span
                className={cx(
                  "rounded px-1.5 py-0.5 text-[10px] font-bold",
                  gradeBadgeClass(dim.grade),
                )}
              >
                {dim.grade === "NEEDS_IMPROVEMENT"
                  ? "Revise"
                  : dim.grade === "FAIR"
                    ? "Fair"
                    : "Pass"}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Fold warning */}
      {!fold.hookPresent && (
        <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
          <p className="text-body-2-regular text-text-secondary">
            <strong className="text-text-primary">265-char fold check:</strong>{" "}
            Lead your About section with a concrete outcome instead of a generic
            opener so recruiters see value before &ldquo;see more&rdquo;.
          </p>
        </div>
      )}

      {/* Recruiter / Mod Checklist */}
      <div className="space-y-2 border-t border-separator-border pt-4">
        <p className="text-caption-1-semibold uppercase text-text-tertiary">
          Recruiter Checklist ({checklistPassed}/{checklistItems.length})
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2">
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
                "flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-start text-caption-1-regular transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                item.passed
                  ? "border-separator-border bg-background-secondary-default text-text-primary"
                  : "border-border-button-default bg-background-primary-default text-text-secondary",
              )}
            >
              {item.passed ? (
                <RiCheckLine className="size-4 shrink-0 text-accent-600" aria-hidden="true" />
              ) : (
                <RiCloseLine className="size-4 shrink-0 text-text-tertiary" aria-hidden="true" />
              )}
              <span className="flex-1">{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 5-minute quick wins */}
      <div className="border-t border-separator-border pt-4">
        <h3 className="mb-2 text-caption-1-semibold uppercase text-text-tertiary">
          5-minute quick wins
        </h3>
        {quickWins.length > 0 ? (
          <ul className="list-disc space-y-1 ps-5 text-body-2-regular text-text-secondary">
            {quickWins.slice(0, 4).map((win, i) => (
              <li key={i}>{win}</li>
            ))}
          </ul>
        ) : (
          <p className="text-body-2-regular text-text-secondary">
            No quick wins pending &mdash; your profile is in great shape.
          </p>
        )}
      </div>
    </section>
  );
}
