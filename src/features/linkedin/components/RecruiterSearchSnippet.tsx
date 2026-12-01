"use client";

import React from "react";
import { cx } from "@/utils/cx";

/* ── BoardUI semantic tokens ──────────────────────────────────────────── */
const BG_DEFAULT = "bg-background-primary-default";
const BG_CARD = "bg-background-primary-default";
const BORDER = "border-border-button-default";
const TEXT_PRIMARY = "text-text-primary";
const TEXT_SECONDARY = "text-text-secondary";
const TEXT_MUTED = "text-text-tertiary";
const SHAPE_ROUNDED = "rounded-2xl";
const TRANSITION = "transition-all";
const HOVER = "hover:border-border-button-default/40";
const SHADOW = "shadow-sm";

/* ── Component ─────────────────────────────────────────────────────────── */

export interface RecruiterSearchSnippetProps {
  profile: import("@/services/linkedin/profileScorer").RawLinkedInProfile;
  /** Real full name from user data. When omitted, falls back to profile headline parsing. */
  fullName?: string;
  /** Real LinkedIn profile URL; when omitted, derived from profile headline. */
  linkedinUrl?: string;
}

export function RecruiterSearchSnippet({
  profile,
  fullName,
  linkedinUrl,
}: RecruiterSearchSnippetProps) {
  const effectiveFullName = fullName ?? profile.headline?.replace(/ at .*$/, "").replace(/\|.*$/, "").trim() ?? "Alex Rivera";
  const effectiveLinkedinUrl = linkedinUrl ?? `/dashboard/linkedin`;

  const topSkills = (profile.skills ?? [])
    .filter((s) => s.endorsementsCount)
    .slice(0, 5);

  return (
    <section className={cx(BG_DEFAULT, BORDER, SHAPE_ROUNDED, "p-6 sm:p-8", SHADOW)}>
      <h2 className={cx("text-title-2-medium", "font-bold", TEXT_PRIMARY, "mb-5")}>
        LinkedIn Recruiter Search Result
      </h2>

      <div className={cx("grid", "gap-4", "md:grid-cols-2")}>
        {/* Left: Card 1 – primary profile headline */}
        <article className={cx(BG_CARD, BORDER, SHAPE_ROUNDED, "p-5", TRANSITION, HOVER)}>
          <div className={cx("flex", "items-start", "gap-4")}>
            <div
              className={cx(
                "w-14",
                "h-14",
                "rounded-full",
                "bg-button-primary",
                "text-text-white",
                "flex",
                "items-center",
                "justify-center",
                "font-bold",
                "text-base",
                "shrink-0",
              )}
            >
              {effectiveFullName.split(" ")[0]?.charAt(0) ?? "A"}
            </div>
            <div className={cx("flex-1", "min-w-0")}>
              <h3 className={cx("text-base", "font-bold", TEXT_PRIMARY, "hover:underline", "cursor-pointer")}>
                {effectiveFullName}
              </h3>
              <p className={cx("text-sm", TEXT_SECONDARY, "line-clamp-2")}>
                {profile.headline ?? "Senior Full-Stack Engineer"}
              </p>
              <div className={cx("mt-2", "flex", "items-center", "gap-2")}>
                <span className={cx("text-xs", TEXT_MUTED)} aria-hidden="true">&#128205;</span>
                <span className={cx("text-xs", TEXT_SECONDARY)}>{profile.location ?? "New York, New York, United States"}</span>
                <span className={cx("text-xs", TEXT_MUTED)} aria-hidden="true">&middot;</span>
                <span className={cx("text-xs", TEXT_SECONDARY)}>500+ connections</span>
              </div>
            </div>
          </div>
        </article>

        {/* Right: Card 2 – skills at-a-glance */}
        <article className={cx(BG_CARD, BORDER, SHAPE_ROUNDED, "p-5", TRANSITION, HOVER)}>
          <div className={cx("flex", "flex-col", "gap-3")}>
            <p className={cx("text-xs", "uppercase", "tracking-wider", TEXT_MUTED, "mb-1")}>
              Top Skills
            </p>
            <div className={cx("flex", "flex-wrap", "gap-2")}>
              {topSkills.length > 0 ? (
                topSkills.map((s) => (
                  <span
                    key={s.name}
                    className={cx(
                      "px-2.5",
                      "py-1",
                      "rounded-lg",
                      "bg-background-secondary-default",
                      BORDER,
                      "text-text-primary",
                      "text-[10px]",
                      "font-bold",
                      TRANSITION,
                      HOVER,
                    )}
                  >
                    {s.name}
                  </span>
                ))
              ) : (
                <span className={cx("text-xs", TEXT_MUTED)}>
                  No endorsed skills listed yet.
                </span>
              )}
            </div>

            <p className={cx("text-xs", TEXT_MUTED)}>500+ connections</p>

            <button
              type="button"
              onClick={() => window.open(effectiveLinkedinUrl, "_blank")}
              className={cx(
                "min-h-[44px]",
                "w-full",
                "py-2",
                "rounded-xl",
                "bg-button-primary",
                "text-text-white",
                "font-semibold",
                "hover:bg-text-tertiary",
                "transition-colors",
                "text-sm",
                "active:scale-[0.98]",
                "focus-visible:outline-none",
                "focus-visible:ring-2",
                "focus-visible:ring-border-focus-ring",
              )}
            >
              View Full Profile
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}