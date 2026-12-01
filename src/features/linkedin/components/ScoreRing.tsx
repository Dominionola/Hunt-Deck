"use client";

import React from "react";
import { cx } from "@/utils/cx";

export interface ScoreRingProps {
  /** Current numeric value. */
  value: number;
  /** Maximum value (100 for overall, 10 for section scores). */
  max?: number;
  /** Optional subtitle inside the ring (e.g. "Overall" or "/10"). */
  label?: string;
  size?: "sm" | "md" | "lg";
}

function strokeClass(percent: number): string {
  if (percent >= 80) return "stroke-chart-2-active";
  if (percent >= 50) return "stroke-chart-3-active";
  return "stroke-chart-1-active";
}

function textToneClass(percent: number): string {
  if (percent >= 80) return "text-status-lime-text";
  if (percent >= 50) return "text-status-yellow-text";
  return "text-status-rose-text";
}

export function ScoreRing({
  value,
  max = 100,
  label,
  size = "md",
}: ScoreRingProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.max(0, Math.min(safeMax, value));
  const percent = Math.round((clamped / safeMax) * 100);

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - percent / 100);

  const boxClass =
    size === "lg" ? "size-24" : size === "sm" ? "size-14" : "size-20";
  const valueClass =
    size === "lg"
      ? "text-title-1-medium"
      : size === "sm"
        ? "text-body-medium"
        : "text-title-2-medium";

  return (
    <div
      role="img"
      aria-label={`Score ${clamped} out of ${safeMax}`}
      className={cx("relative inline-flex shrink-0 items-center justify-center", boxClass)}
    >
      <svg viewBox="0 0 80 80" className="size-full -rotate-90">
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          strokeWidth="6"
          className="stroke-background-tertiary-default"
        />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={cx(
            "transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none",
            strokeClass(percent),
          )}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={cx("font-bold leading-none", valueClass, textToneClass(percent))}>
          {clamped}
        </span>
        {label && (
          <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-tertiary">
            {label}
          </span>
        )}
      </div>
    </div>
  );
}
