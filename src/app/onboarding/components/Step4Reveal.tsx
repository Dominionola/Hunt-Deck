"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  RiArrowLeftLine as RemixArrowLeftLine,
  RiArrowRightLine as RemixArrowRightLine,
  RiCheckboxCircleFill,
  RiExternalLinkLine as RemixExternalLinkLine,
  RiEyeLine as RemixEyeLine,
  RiMapPinLine as RemixMapPinLine,
  RiMoneyDollarCircleLine as RemixMoneyDollarCircleLine,
  RiRefreshLine as RemixRefreshLine,
} from "@remixicon/react";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import { Chip } from "@/components/base/badges/chip";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Skeleton, SkeletonText } from "@/components/base/skeleton/skeleton";
import type { SkillItem } from "@/lib/validations/onboarding";
import type { ResumeParsedData } from "@/lib/validations/resume";
import {
  loadLiveRevealMatches,
  type LiveRevealMatchCard,
  type LoadRevealMatchesResult,
} from "@/features/onboarding/revealMatches";
import { cx } from "@/utils/cx";

interface Step4RevealProps {
  candidateSkills?: SkillItem[];
  parsedResume?: ResumeParsedData;
  targetTitles?: string[];
  preferredLocations?: string[];
  minSalary?: number;
  workArrangement?: string;
  isScratchMode?: boolean;
  onBack: () => void;
  onEnterDashboard: () => void;
  isSubmitting?: boolean;
}

export function Step4Reveal({
  candidateSkills,
  parsedResume,
  targetTitles,
  preferredLocations,
  minSalary = 0,
  workArrangement = "ANY",
  isScratchMode = false,
  onBack,
  onEnterDashboard,
  isSubmitting = false,
}: Step4RevealProps) {
  const [previewedId, setPreviewedId] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; data: LoadRevealMatchesResult }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await loadLiveRevealMatches({
          candidateSkills,
          parsedResume,
          targetTitles,
          preferredLocations,
          minSalary,
          workArrangement,
          isScratchMode,
        });
        if (!cancelled) {
          setState({ status: "ready", data });
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            status: "error",
            message:
              error instanceof Error
                ? error.message
                : "Live opportunities could not be loaded right now.",
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    candidateSkills,
    parsedResume,
    targetTitles,
    preferredLocations,
    minSalary,
    workArrangement,
    isScratchMode,
    reloadNonce,
  ]);

  const handleRetry = useCallback(() => {
    setState({ status: "loading" });
    setReloadNonce((n) => n + 1);
  }, []);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(val);

  const matches: LiveRevealMatchCard[] = state.status === "ready" ? state.data.matches : [];
  const sourceLabel =
    state.status === "ready"
      ? state.data.source === "personalized"
        ? "Live vector-matched opportunities from your uploaded resume."
        : state.data.source === "catalog"
          ? "Live ATS opportunities matching your selected preferences."
          : state.data.source === "broad_catalog"
            ? "Recent live ATS opportunities scored against your confirmed skills (broadened because exact filter matches were empty)."
            : "No live opportunities matched in the catalog yet."
      : "Loading live opportunities matching your preferences...";

  return (
    <div className="w-full">
      <div className="mb-8 text-center">
        <h1 className="mb-2 text-2xl font-semibold tracking-tight text-[#16213A] sm:text-3xl">
          Your tailored match radar,{" "}
          <span className="font-serif font-normal italic text-[#2D5F8A]">
            in sharp focus.
          </span>
        </h1>
        <p className="mx-auto max-w-xl text-sm text-[#5B6478]">
          {sourceLabel}{" "}
          {targetTitles && targetTitles.length > 0 && (
            <>
              Targets: <strong className="text-[#16213A]">{targetTitles.join(", ")}</strong>
              {minSalary > 0 && (
                <>
                  {" · "}
                  <strong className="font-mono tabular-nums text-[#16213A]">
                    {formatCurrency(minSalary)}+
                  </strong>
                </>
              )}
              {" · "}
              {workArrangement.toLowerCase().replace("_", " ")}
            </>
          )}
        </p>
      </div>

      {state.status === "loading" && (
        <div role="status" aria-label="Loading live job matches" className="mb-8 space-y-4">
          {Array.from({ length: 3 }, (_, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-2xl border border-[#E5E1D8] bg-[#FAF7F0] p-5 sm:p-6"
            >
              <div className="flex flex-wrap gap-2">
                <Skeleton shape="rect" className="h-5 w-24 rounded-full" />
                <Skeleton shape="rect" className="h-5 w-28 rounded-full" />
                <Skeleton shape="rect" className="h-5 w-20 rounded-full" />
              </div>
              <Skeleton shape="text" className="h-5 w-2/3" />
              <SkeletonText lines={2} lineClassName="h-3.5" />
            </div>
          ))}
        </div>
      )}

      {state.status === "error" && (
        <div
          role="alert"
          className="mb-8 flex flex-col items-center justify-between gap-4 rounded-2xl border border-[#E5E1D8] bg-white p-6 text-center sm:flex-row sm:text-start"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#16213A]">
              Live preview unavailable
            </h2>
            <p className="text-sm text-[#5B6478]">{state.message}</p>
          </div>
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            leadingIcon={RemixRefreshLine}
            onClick={handleRetry}
          >
            Retry
          </Button>
        </div>
      )}

      {state.status === "ready" && matches.length === 0 && (
        <div className="mb-8 rounded-2xl border border-[#E5E1D8] bg-white p-6 text-center shadow-xs">
          <h2 className="text-base font-semibold text-[#16213A]">
            No live vacancies loaded yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#5B6478]">
            Your preferences and verified skills are ready to save. Enter Mission Control to search live global catalogs or adjust your target filters.
          </p>
        </div>
      )}

      {state.status === "ready" && matches.length > 0 && (
        <div className="mb-8 space-y-4">
          {matches.map((job) => {
            const isPreviewing = previewedId === job.id;

            return (
              <div
                key={job.id}
                className={cx(
                  "flex flex-col justify-between gap-5 rounded-2xl border bg-white p-5 shadow-xs transition-all sm:p-6 md:flex-row md:items-center",
                  isPreviewing
                    ? "border-[#2D5F8A] ring-1 ring-[#2D5F8A]/20"
                    : "border-[#E5E1D8] hover:border-[#2D5F8A]/40"
                )}
              >
                <div className="flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[#E5E1D8] bg-[#FAF7F0] px-2.5 py-0.5 text-[11px] font-semibold text-[#16213A]">
                      {job.companyName}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-[#5B6478]">
                      <RemixMapPinLine className="size-3.5" aria-hidden="true" />
                      {job.location}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-xs tabular-nums text-[#5B6478]">
                      <RemixMoneyDollarCircleLine className="size-3.5" aria-hidden="true" />
                      {job.compensationRange}
                    </span>
                    <Chip variant="caption" color="soft">
                      {job.atsSource}
                    </Chip>
                    {job.matchesTargetRole && (
                      <Chip variant="caption" color="blue">
                        Target role match
                      </Chip>
                    )}
                  </div>

                  <h3 className="text-base font-semibold text-[#16213A]">
                    {job.roleTitle}
                  </h3>

                  <div className="space-y-1 text-xs text-[#5B6478]">
                    <div className="flex items-center gap-1.5 text-emerald-800">
                      <RiCheckboxCircleFill className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                      <span>
                        {job.totalSkillsRequiredCount > 0
                          ? `${job.verifiedSkillsMetCount} of ${job.totalSkillsRequiredCount} detected stack skills matched${
                              job.matchedSkillsSample.length > 0
                                ? ` (${job.matchedSkillsSample.join(", ")})`
                                : ""
                            }`
                          : "Live ATS opportunity indexed from database"}
                      </span>
                    </div>
                  </div>

                  {isPreviewing && (
                    <div className="mt-2 space-y-2 rounded-xl border border-[#E5E1D8] bg-[#FAF7F0] p-3 text-xs text-[#5B6478]">
                      {job.companySummary && <p>{job.companySummary}</p>}
                      {job.applicationUrl && (
                        <ButtonLink
                          href={job.applicationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          variant="ghost"
                          className="min-h-11 px-0 text-xs"
                          trailingIcon={RemixExternalLinkLine}
                        >
                          Open live ATS posting
                        </ButtonLink>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-col items-stretch justify-between gap-3 border-t border-[#E5E1D8] pt-3 sm:flex-row sm:items-center md:flex-col md:items-end md:justify-center md:border-t-0 md:pt-0">
                  <CompatibilityRating
                    variant="compact"
                    score={job.fitScore}
                    label={job.scoreSource === "semantic" ? "Vector match" : "Fit score"}
                    explanation={
                      job.scoreSource === "semantic"
                        ? "Semantic vector similarity from your uploaded resume combined with 4-factor compatibility breakdown."
                        : "Computed from your verified skills (40%), experience (30%), role title (20%), and location (10%)."
                    }
                    factors={job.factors}
                    className="w-full sm:w-44"
                  />

                  <Button
                    variant="secondary"
                    className="min-h-11"
                    leadingIcon={RemixEyeLine}
                    onClick={() => setPreviewedId(isPreviewing ? null : job.id)}
                  >
                    {isPreviewing ? "Hide Details" : "Inspect Match"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-4 rounded-2xl border border-[#E5E1D8] bg-white p-6 text-center shadow-xs sm:p-8">
        <div className="mx-auto max-w-md">
          <Button
            disabled={isSubmitting}
            onClick={onEnterDashboard}
            className="mx-auto min-h-11 w-full rounded-full sm:w-auto sm:px-8"
            trailingIcon={RemixArrowRightLine}
          >
            {isSubmitting ? "Entering Mission Control..." : "Enter My Mission Control"}
          </Button>
          <p className="mt-2.5 text-xs text-[#5B6478]">
            Save your profile and open your live job &amp; pipeline workspace.
          </p>
        </div>

        <div className="flex items-center justify-center pt-2">
          <Button
            variant="ghost"
            onClick={onBack}
            className="min-h-11"
            leadingIcon={RemixArrowLeftLine}
          >
            Recalibrate Career Targets
          </Button>
        </div>
      </div>
    </div>
  );
}
