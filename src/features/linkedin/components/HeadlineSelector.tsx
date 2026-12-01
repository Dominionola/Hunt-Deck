"use client";

import React, { useState } from "react";
import { cx } from "@/utils/cx";
import { Check, Copy } from "@phosphor-icons/react";
import { toast } from "@/components/base/toast/toast";

/* ── BoardUI semantic tokens ──────────────────────────────────────────── */
const BG_DEFAULT = "bg-background-primary-default";
const BG_CARD = "bg-background-primary-default";
const BORDER = "border-border-button-default";
const TEXT_PRIMARY = "text-text-primary";
const TEXT_SECONDARY = "text-text-secondary";
const TEXT_MUTED = "text-text-tertiary";
const TEXT_CAPTION = "text-caption-1-semibold";
const SHAPE_ROUNDED = "rounded-2xl";
const TRANSITION = "transition-all";
const HOVER = "hover:border-border-button-default/40";
const SHADOW = "shadow-sm";
const FLEX = "flex";
const FLEX_ROW = "flex-row";
const GAP_2 = "gap-2";

/* ── Tone labels ──────────────────────────────────────────────────────── */
const toneLabels = {
  modern_tech: "Modern Tech",
  executive: "Executive",
  warm: "Warm",
  roaster: "Roaster",
};

/* ── Tone button classes ──────────────────────────────────────────────── */
function toneButtonClasses(isSelected: boolean): string {
  if (isSelected) {
    return `${TEXT_CAPTION} bg-button-primary text-text-white shadow-xs`;
  }
  return `${TEXT_SECONDARY} hover:text-text-primary`;
}

/* ── Component ─────────────────────────────────────────────────────────── */

type HeadlineVariant = {
  id: string;
  headline: string;
  style: "modern_tech" | "executive" | "warm" | "roaster";
  characterCount: number;
  predictedSearchScore: number;
  searchRank: number;
};

export interface HeadlineSelectorProps {
  variants: HeadlineVariant[];
  selectedId: string;
  onSelect: (id: string) => void;
  tone?: "modern_tech" | "executive" | "warm" | "roaster";
  onToneChange?: (tone: "modern_tech" | "executive" | "warm" | "roaster") => void;
}

export function HeadlineSelector({
  variants,
  selectedId,
  onSelect,
  tone = "modern_tech",
  onToneChange,
}: HeadlineSelectorProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(`copy_${label}`);
    toast.success("Copied to clipboard", {
      description: `${label} ready to paste directly into LinkedIn profile editor.`,
    });
    setTimeout(() => setCopiedKey(null), 2500);
  };

  return (
    <section className={cx(BG_DEFAULT, BORDER, SHAPE_ROUNDED, "p-6 sm:p-8", SHADOW)}>
      <h2 className={cx("text-title-2-medium", "font-bold", TEXT_PRIMARY, "mb-5")}>
        Recruiter-Optimized Headlines
      </h2>

      {/* Tone selector */}
      <div className={cx("mb-6", FLEX, FLEX_ROW, GAP_2, BG_CARD, BORDER, TRANSITION, HOVER)}>
        <button
          key="modern_tech"
          type="button"
          onClick={() => onToneChange?.("modern_tech")}
          className={toneButtonClasses(tone === "modern_tech")}
        >
          Modern Tech
        </button>
        <button
          key="executive"
          type="button"
          onClick={() => onToneChange?.("executive")}
          className={toneButtonClasses(tone === "executive")}
        >
          Executive
        </button>
        <button
          key="warm"
          type="button"
          onClick={() => onToneChange?.("warm")}
          className={toneButtonClasses(tone === "warm")}
        >
          Warm
        </button>
        <button
          key="roaster"
          type="button"
          onClick={() => onToneChange?.("roaster")}
          className={toneButtonClasses(tone === "roaster")}
        >
          Roaster
        </button>
      </div>

      {/* 3 ranked variants grid */}
      <div className={cx("grid", "grid-cols-1", "md:grid-cols-3", "gap-4")}>
        {variants.map((variant) => {
          const isSelected = variant.id === selectedId;
          const isCopied = copiedKey === `copy_${variant.headline}`;

          return (
            <div
              key={variant.id}
              onClick={() => onSelect(variant.id)}
              className={cx(
                "p-4",
                "rounded-xl",
                "border",
                TRANSITION,
                "cursor-pointer",
                isSelected
                  ? cx(BG_DEFAULT, BORDER, "ring-1", "ring-border-button-default")
                  : cx(BG_CARD, BORDER, "hover:border-border-button-default/40"),
              )}
            >
              <div className={cx("flex", "items-center", "justify-between", "mb-2")}>
                <span className={cx("text-[11px]", "font-bold", "uppercase", TEXT_PRIMARY)}>
                  Rank #{variant.searchRank ?? 1} &bull;{" "}
                  {toneLabels[variant.style]}
                </span>
                <span className={cx("text-xs", TEXT_MUTED)}>
                  {variant.characterCount}/220 chars
                </span>
              </div>

              <p className={cx("text-sm", "font-semibold", TEXT_PRIMARY, "mb-3", "leading-snug")}>
                {variant.headline}
              </p>

              <div className={cx("flex", "items-center", "justify-between", "pt-2", "border-t", `border-${BORDER}/60`)}>
                <span className={cx("text-[11px]", TEXT_MUTED)}>
                  Search SEO Score: <strong className={cx(TEXT_PRIMARY, "font-mono")}>
                    {variant.predictedSearchScore}%
                  </strong>
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopy(variant.headline, "Headline");
                  }}
                  className={cx(
                    "min-h-[44px]",
                    "px-3.5",
                    "py-1.5",
                    `rounded-lg`,
                    BG_CARD,
                    BORDER,
                    "hover:border-border-button-default",
                    "text-xs",
                    "font-semibold",
                    TEXT_PRIMARY,
                    FLEX,
                    "items-center",
                    "gap-1.5",
                    TRANSITION,
                    HOVER,
                    "active:scale-[0.98]",
                  )}
                >
                  {isCopied ? (
                    <>
                      <Check size={14} className="text-accent-700" />
                      <span className="text-accent-900">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>Copy Headline</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}