"use client";

import { useState } from "react";
import { Focusable } from "react-aria-components";
import { Chip } from "@/components/base/badges/chip";
import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";
import { useCountUp } from "@/hooks/use-count-up";
import { cx } from "@/utils/cx";

export interface SubmissionWeekPoint {
  key: string;
  label: string;
  fullLabel: string;
  count: number;
}

interface SubmissionActivityChartProps {
  weeks: SubmissionWeekPoint[];
  title?: string;
  subtitle?: string;
  footnote?: string;
  className?: string;
}

/**
 * Shared BoardUI-powered submission velocity bar chart with rolling count-up
 * headline and accessible hover/focus tooltip readouts.
 */
export function SubmissionActivityChart({
  weeks,
  title = "Submission activity",
  subtitle = "Six weeks, starting Monday · UTC",
  footnote = "Only applications with a recorded submission date appear here.",
  className,
}: SubmissionActivityChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const totalCount = weeks.reduce((sum, week) => sum + week.count, 0);
  const activeWeek =
    activeIndex !== null && activeIndex >= 0 && activeIndex < weeks.length
      ? weeks[activeIndex]
      : null;

  const targetCount = activeWeek ? activeWeek.count : totalCount;
  const displayCount = useCountUp(targetCount, 280);
  const maxCount = Math.max(1, ...weeks.map((week) => week.count));

  return (
    <section
      className={cx(
        "min-w-0 rounded-3xl border border-border-button-default bg-background-primary-default p-4 sm:p-6",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-title-3-semibold text-text-primary">{title}</h2>
          <p className="mt-1 text-body-2-regular text-text-secondary">{subtitle}</p>
        </div>
        <Chip variant="caption" color={activeWeek ? "blue" : "soft"}>
          {activeWeek ? activeWeek.fullLabel : "6-week total"}
        </Chip>
      </div>

      <div className="mt-4 flex items-baseline gap-2">
        <strong className="text-title-1-medium tabular-nums text-text-primary">
          {displayCount.toLocaleString("en-US")}
        </strong>
        <span className="text-caption-1-regular text-text-tertiary">
          {displayCount === 1 ? "submission" : "submissions"}
        </span>
      </div>

      <div
        className="mt-4 flex h-36 items-end gap-1 sm:gap-2"
        role="group"
        aria-label={weeks
          .map((w) => `${w.fullLabel}: ${w.count} ${w.count === 1 ? "submission" : "submissions"}`)
          .join("; ")}
      >
        {weeks.map((week, i) => {
          const isHighlighted = activeIndex === i || (activeIndex === null && i === weeks.length - 1);
          const barHeight = week.count === 0 ? 4 : Math.max(12, Math.round((week.count / maxCount) * 88));
          return (
            <TooltipTrigger key={week.key} delay={0}>
              <Focusable>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(i)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(i)}
                  onBlur={() => setActiveIndex(null)}
                  aria-label={`${week.fullLabel}: ${week.count} ${week.count === 1 ? "submission" : "submissions"}`}
                  className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <span className="text-caption-1-semibold tabular-nums text-text-primary">
                    {week.count}
                  </span>
                  <div
                    className={cx(
                      "w-4 sm:w-6 shrink-0 rounded-t-lg transition-[height,background-color] duration-300 ease-out motion-reduce:transition-none",
                      isHighlighted ? "bg-chart-1-active" : "bg-chart-1 group-hover:bg-chart-1-active"
                    )}
                    style={{ height: barHeight }}
                  />
                  <span className="whitespace-nowrap text-[10px] sm:text-caption-1-regular text-text-tertiary">
                    {week.label}
                  </span>
                </button>
              </Focusable>
              <Tooltip>
                {week.count} {week.count === 1 ? "submission" : "submissions"} · {week.fullLabel}
              </Tooltip>
            </TooltipTrigger>
          );
        })}
      </div>

      <p className="mt-4 text-caption-1-regular text-text-tertiary">{footnote}</p>
    </section>
  );
}
