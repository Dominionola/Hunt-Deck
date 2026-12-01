"use client";

import React, { useState } from "react";
import { cx } from "@/utils/cx";
import { toast } from "@/components/base/toast/toast";

/* ── BoardUI semantic tokens ──────────────────────────────────────────── */
const BG_DEFAULT = "bg-background-primary-default";
const BG_CARD = "bg-background-primary-default";
const BORDER = "border-border-button-default";
const TEXT_PRIMARY = "text-text-primary";
const TEXT_SECONDARY = "text-text-secondary";
const TEXT_MUTED = "text-text-tertiary";
const TEXT_CAPTION = "text-caption-1-semibold";
const SHAPE_ROUNDED = "rounded-3xl";
const SHAPE_MED = "rounded-lg";
const TRANSITION = "transition-all";
const HOVER = "hover:border-border-button-default/40";
const SHADOW = "shadow-sm";

/* ── Fold constant ─────────────────────────────────────────────────────── */
const FOLD_CHAR_LIMIT = 265;

/* ── Tone options the picker can emit ──────────────────────────────────── */
type Tone = "modern_tech" | "executive" | "warm" | "roaster";

/* ── Tone pill classes (pre-built to avoid nested template literals) ──── */
function tonePillClasses(isSelected: boolean): string {
  if (isSelected) {
    return `${TEXT_CAPTION} bg-text-primary text-text-white shadow-xs`;
  }
  return `${TEXT_SECONDARY} hover:text-text-primary`;
}

/* ── Component ─────────────────────────────────────────────────────────── */

export interface AboutSectionEditorProps {
  /** Initial tone; defaults to "modern_tech". */
  initialTone?: Tone;
  /** Optional pre-filled about text. */
  initialAbout?: string;
  /** Called when the user picks a new tone. */
  onToneChange?: (tone: Tone) => void;
  /** Called when the about text changes (controlled mode). */
  onAboutChange?: (text: string) => void;
  /** Called when the user finishes editing (e.g., "save"). */
  onSave?: (text: string, tone: Tone) => void;
}

/** Build the tone-pill buttons given the currently selected tone. */
function tonePills(selected: Tone, onPick: (tone: Tone) => void) {
  return ([
    ["modern_tech", "Modern Tech"],
    ["executive", "Executive"],
    ["warm", "Warm"],
    ["roaster", "Roaster"],
  ] as const).map(([key, label]) => {
    const isSelected = selected === key;
    return (
      <button
        key={key}
        type="button"
        onClick={() => onPick(key)}
        className={cx(
          "min-h-[44px]",
          "px-3",
          "rounded-md",
          TRANSITION,
          "active:scale-[0.98]",
          "focus-visible:outline-none",
          "focus-visible:ring-2",
          "focus-visible:ring-border-focus-ring",
          tonePillClasses(isSelected),
        )}
      >
        {label}
      </button>
    );
  });
}

export function AboutSectionEditor({
  initialTone = "modern_tech",
  initialAbout = "",
  onToneChange,
  onAboutChange,
  onSave,
}: AboutSectionEditorProps) {
  const [tone, setTone] = useState<Tone>(initialTone);
  const [about, setAbout] = useState<string>(initialAbout);
  const [isEditing, setIsEditing] = useState(false);

  /* ── Fold detection (first 265 chars) ──────────────────────────────── */
  const foldRemaining = FOLD_CHAR_LIMIT - about.length;

  /* ── Tone change handler ──────────────────────────────────────────── */
  const handleToneChange = (newTone: Tone) => {
    setTone(newTone);
    onToneChange?.(newTone);
  };

  /* ── About text change (controlled) ───────────────────────────────── */
  const handleAboutChange = (newText: string) => {
    setAbout(newText);
    onAboutChange?.(newText);
  };

  /* ── Save handler ─────────────────────────────────────────────────── */
  const handleSave = () => {
    onSave?.(about, tone);
    toast.success("About section saved", {
      description: "Your narrative is ready to paste into the LinkedIn editor.",
    });
    setIsEditing(false);
  };

  return (
    <section className={cx(
      BG_DEFAULT,
      BORDER,
      SHAPE_ROUNDED,
      "p-6 sm:p-8",
      SHADOW,
    )}>
      {/* Header: tone picker + fold indicator */}
      <header className={cx("mb-6", "flex", "flex-col", "sm:flex-row", "gap-3", "items-start", "sm:items-center", "sm:justify-between")}>
        {/* Tone selector pills */}
        <div className={cx("flex", "flex-wrap", "gap-1")}>
          {tonePills(tone, handleToneChange)}
        </div>

        {/* Fold info */}
        {about.length > 0 && (
          <div className={cx("text-xs", TEXT_MUTED)}>
            <span className="font-semibold">Fold:</span>{" "}
            <span className={TEXT_SECONDARY}>
              {foldRemaining > 0
                ? `${foldRemaining}/265 chars remaining`
                : `-${about.length - FOLD_CHAR_LIMIT} chars over`}
            </span>
          </div>
        )}
      </header>

      {/* Editable area or display */}
      {isEditing ? (
        <textarea
          className={cx(
            "min-h-[200px]",
            "w-full",
            SHAPE_MED,
            BG_CARD,
            BORDER,
            "p-4",
            TRANSITION,
            HOVER,
            "focus-visible:outline-none",
            "focus-visible:ring-2",
            "focus-visible:ring-border-focus-ring",
            "resize-y",
            TEXT_PRIMARY,
          )}
          value={about}
          onChange={(e) => handleAboutChange(e.target.value)}
          placeholder="Tell your story… what makes you unique? Highlight a key achievement, your passion, or your distinctive approach."
        />
      ) : (
        <div
          className={cx(
            "min-h-[200px]",
            "w-full",
            SHAPE_MED,
            BG_CARD,
            BORDER,
            "p-4",
            "whitespace-pre-wrap",
            about.trim() === "" ? TEXT_MUTED : TEXT_SECONDARY,
          )}
        >
          {about.trim() === ""
            ? "Tell your story… what makes you unique? Highlight a key achievement, your passion, or your distinctive approach."
            : about}
        </div>
      )}

      {/* Action bar */}
      <div className={cx("mt-6", "flex", "flex-col", "sm:flex-row", "gap-2", "justify-end")}>
        {!isEditing && (
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className={cx(
              "min-h-[44px]",
              "px-4",
              "py-2",
              "rounded-xl",
              "bg-button-primary",
              "text-text-white",
              "font-semibold",
              TRANSITION,
              HOVER,
              "active:scale-[0.98]",
              "focus-visible:outline-none",
              "focus-visible:ring-2",
              "focus-visible:ring-border-focus-ring",
            )}
          >
            Optimize Your About
          </button>
        )}

        {isEditing && (
          <>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className={cx(
                "min-h-[44px]",
                "px-4",
                "py-2",
                "rounded-xl",
                BG_CARD,
                BORDER,
                "text-text-primary",
                "font-semibold",
                TRANSITION,
                HOVER,
                "active:scale-[0.98]",
                "focus-visible:outline-none",
                "focus-visible:ring-2",
                "focus-visible:ring-border-focus-ring",
              )}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className={cx(
                "min-h-[44px]",
                "px-4",
                "py-2",
                "rounded-xl",
                "bg-button-primary",
                "text-text-white",
                "font-semibold",
                TRANSITION,
                HOVER,
                "active:scale-[0.98]",
                "focus-visible:outline-none",
                "focus-visible:ring-2",
                "focus-visible:ring-border-focus-ring",
              )}
            >
              Save
            </button>
          </>
        )}
      </div>
    </section>
  );
}