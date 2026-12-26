"use client";

import { useQuery } from "@tanstack/react-query";
import { RiExternalLinkLine, RiSparklingLine } from "@remixicon/react";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import {
  Drawer,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
} from "@/components/base/drawer/drawer";
import { SkeletonText } from "@/components/base/skeleton/skeleton";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import type { JobListing } from "@/lib/validations/jobListing";
import { applyLinkLabel } from "@/services/jobs/applySource";

export type DrawerJobItem = JobListing & {
  description?: string;
  publicSlug?: string;
  sourceName?: string;
  isExternalFeed?: boolean;
};

interface JobDetailDrawerProps {
  job: DrawerJobItem | null;
  onClose: () => void;
  savingJobId: string | null;
  onTailorFreehire: (publicSlug: string) => void;
  onTailorExternal: (job: DrawerJobItem) => void;
}

export function formatSalaryRange(min?: number | null, max?: number | null): string | null {
  if (!min && !max) return null;
  const fmt = (n: number) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`);
  if (min && max && min !== max) return `${fmt(min)} – ${fmt(max)}`;
  if (min) return `${fmt(min)}+`;
  if (max) return `Up to ${fmt(max)}`;
  return null;
}

export function JobDetailDrawer({
  job,
  onClose,
  savingJobId,
  onTailorFreehire,
  onTailorExternal,
}: JobDetailDrawerProps) {
  const jobId = job?.id ?? null;
  const inlineDescription = job?.description ?? null;
  const shouldFetchDetail = Boolean(
    jobId && !inlineDescription && !job?.isExternalFeed && !job?.publicSlug
  );

  const detailQuery = useQuery({
    queryKey: ["jobs", "detail", jobId],
    enabled: shouldFetchDetail,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId!)}`, { signal });
      if (!res.ok) {
        throw new Error("Could not load full job description.");
      }
      const data = (await res.json()) as { job?: { description?: string } };
      return data.job?.description ?? "";
    },
    staleTime: 5 * 60_000,
  });

  const description = inlineDescription ?? detailQuery.data ?? null;
  const loadingDesc = shouldFetchDetail && detailQuery.isPending;
  const descError =
    shouldFetchDetail && detailQuery.isError
      ? detailQuery.error instanceof Error
        ? detailQuery.error.message
        : "Could not load full job description."
      : null;
  const salaryLabel = job ? formatSalaryRange(job.salaryMin, job.salaryMax) : null;
  const isBusy = Boolean(
    job && (savingJobId === job.id || (job.publicSlug && savingJobId === job.publicSlug))
  );

  return (
    <Drawer
      isOpen={Boolean(job)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {job && (
        <>
          <DrawerHeader
            title={job.title}
            description={`${job.company} · ${job.sourceName ?? job.atsPlatform}`}
          />
          <DrawerBody className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Chip variant="caption" color="soft">
                {job.location || "Location not listed"}
              </Chip>
              <Chip variant="caption" color="soft">
                {
                  {
                    REMOTE_ONLY: "Remote",
                    HYBRID: "Hybrid",
                    ONSITE: "On-site",
                    ANY: "Arrangement not specified",
                  }[job.remoteType]
                }
              </Chip>
              {salaryLabel && (
                <Chip variant="caption" color="lime">
                  {salaryLabel}
                </Chip>
              )}
            </div>

            {job.techStack && job.techStack.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {job.techStack.map((tag) => (
                  <Chip key={`drawer-${job.id}-${tag}`} variant="caption" color="soft">
                    {tag}
                  </Chip>
                ))}
              </div>
            )}

            <CompatibilityRating
              score={job.semanticSimilarity}
              label={job.isExternalFeed || job.publicSlug ? "Profile match" : "Resume similarity"}
              unrankedLabel="Not ranked"
              explanation={
                job.isExternalFeed || job.publicSlug
                  ? "Estimated match from your primary resume skills, target roles, and work arrangement."
                  : "Vector cosine similarity between your primary resume and this posting."
              }
            />

            <div className="space-y-2 border-t border-separator-border pt-4">
              <h3 className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                Job description
              </h3>

              {loadingDesc ? (
                <div className="space-y-2 pt-1">
                  <SkeletonText lines={5} />
                </div>
              ) : descError ? (
                <p className="rounded-xl border border-border-error-default bg-background-secondary-default px-3.5 py-2.5 text-body-2-regular text-text-error-primary">
                  {descError}
                </p>
              ) : description && description.trim().length > 0 ? (
                <div className="max-h-[45vh] overflow-y-auto whitespace-pre-wrap rounded-2xl border border-border-button-default bg-background-secondary-default p-4 text-body-2-regular leading-relaxed text-text-secondary">
                  {description}
                </div>
              ) : (
                <p className="text-body-2-regular text-text-tertiary">
                  Full description was not included in this feed item. Use &ldquo;View posting&rdquo; to inspect the original page.
                </p>
              )}
            </div>
          </DrawerBody>
          <DrawerFooter className="flex flex-wrap items-center justify-end gap-2">
            <ButtonLink
              href={job.applicationUrl}
              target="_blank"
              rel="noopener noreferrer"
              variant="secondary"
              className="min-h-11"
              trailingIcon={RiExternalLinkLine}
            >
              {job.applicationUrl.startsWith("mailto:") ? "Email Founder" : applyLinkLabel(job.applicationUrl, "View posting")}
            </ButtonLink>

            {job.publicSlug ? (
              <Button
                variant="primary"
                leadingIcon={RiSparklingLine}
                className="min-h-11"
                disabled={isBusy}
                onClick={() => onTailorFreehire(job.publicSlug!)}
              >
                {isBusy ? "Preparing workspace…" : "Tailor resume"}
              </Button>
            ) : job.isExternalFeed ? (
              <Button
                variant="primary"
                leadingIcon={RiSparklingLine}
                className="min-h-11"
                disabled={isBusy}
                onClick={() => onTailorExternal(job)}
              >
                {isBusy ? "Preparing workspace…" : "Tailor resume"}
              </Button>
            ) : (
              <ButtonLink
                href={`/dashboard/tailor/${encodeURIComponent(job.id)}`}
                variant="primary"
                leadingIcon={RiSparklingLine}
                className="min-h-11"
              >
                Tailor resume
              </ButtonLink>
            )}
          </DrawerFooter>
        </>
      )}
    </Drawer>
  );
}
