"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { RiLinkM, RiSparklingLine, RiErrorWarningLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@/components/base/modal/modal";
import { z } from "zod";

interface ImportExternalJobModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

type RemoteType = "ANY" | "REMOTE_ONLY" | "HYBRID" | "ONSITE";

const previewResponseSchema = z.object({
  success: z.literal(true),
  extracted: z.object({
    title: z.string(),
    company: z.string(),
    location: z.string(),
    remoteType: z.enum(["ANY", "REMOTE_ONLY", "HYBRID", "ONSITE"]),
    description: z.string(),
    extractedVia: z.enum(["json-ld", "html-text"]),
    warning: z.string().optional(),
  }),
});

export function ImportExternalJobModal({
  isOpen,
  onOpenChange,
}: ImportExternalJobModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [remoteType, setRemoteType] = useState<RemoteType>("ANY");
  const [description, setDescription] = useState("");

  const [isFetchingPreview, setIsFetchingPreview] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setUrl("");
    setTitle("");
    setCompany("");
    setLocation("");
    setRemoteType("ANY");
    setDescription("");
    setNotice(null);
    setError(null);
  };

  const handleFetchFromUrl = async () => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError("Paste a job or careers page URL first, or enter the job details below.");
      return;
    }

    setIsFetchingPreview(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch("/api/jobs/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview", url: trimmedUrl }),
        signal: AbortSignal.timeout(15000),
      });

      const raw = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(
          raw?.error ?? "Could not fetch that URL. Paste the job details below instead."
        );
      }

      const parsed = previewResponseSchema.parse(raw);
      const { extracted } = parsed;
      if (extracted.title) setTitle(extracted.title);
      if (extracted.company) setCompany(extracted.company);
      if (extracted.location) setLocation(extracted.location);
      setRemoteType(extracted.remoteType);
      if (extracted.description) setDescription(extracted.description);
      if (extracted.warning) {
        setNotice(extracted.warning);
      } else {
        setNotice("Details extracted. Review them below and open the tailoring workspace.");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not preview that URL. Paste the job description below."
      );
    } finally {
      setIsFetchingPreview(false);
    }
  };

  const handleImport = async () => {
    setError(null);

    if (title.trim().length < 2) {
      setError("Enter the job title (at least 2 characters).");
      return;
    }
    if (company.trim().length < 1) {
      setError("Enter the company name.");
      return;
    }
    if (description.trim().length < 30) {
      setError("Paste at least 30 characters of the job description so Hunt Deck can score and tailor your resume.");
      return;
    }

    setIsImporting(true);
    try {
      const response = await fetch("/api/jobs/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import",
          url: url.trim(),
          title: title.trim(),
          company: company.trim(),
          location: location.trim(),
          remoteType,
          description: description.trim(),
        }),
        signal: AbortSignal.timeout(30000),
      });

      const raw = (await response.json().catch(() => null)) as {
        error?: string;
        jobId?: string;
      } | null;

      if (!response.ok || !raw?.jobId) {
        throw new Error(raw?.error ?? "Could not import this job right now.");
      }

      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      resetForm();
      onOpenChange(false);
      router.push(`/dashboard/tailor/${encodeURIComponent(raw.jobId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import this job.");
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="lg">
      {({ close }) => (
        <>
          <ModalHeader
            icon={RiLinkM}
            title="Import any external job"
            description="Bring in a role from any company careers page, local job board, or Wellfound/LinkedIn posting—even if it isn't in our catalog yet."
          />
          <ModalBody className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="import-job-url"
                className="block text-caption-1-semibold text-text-secondary"
              >
                Job or careers page URL (optional)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex-1">
                  <Input
                    id="import-job-url"
                    type="url"
                    placeholder="https://company.com/careers or https://wellfound.com/jobs/..."
                    value={url}
                    onChange={setUrl}
                  />
                </div>
                <Button
                  variant="secondary"
                  className="min-h-11 shrink-0"
                  disabled={isFetchingPreview || isImporting}
                  onClick={() => void handleFetchFromUrl()}
                >
                  {isFetchingPreview ? "Fetching…" : "Fetch details"}
                </Button>
              </div>
            </div>

            {notice && (
              <div
                role="status"
                className="rounded-xl border border-border-button-default bg-background-secondary-default px-3.5 py-2.5 text-body-2-regular text-text-secondary"
              >
                {notice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-border-error-default bg-background-secondary-default px-3.5 py-2.5 text-body-2-regular text-text-error-primary"
              >
                <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="import-job-title"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Job title *
                </label>
                <Input
                  id="import-job-title"
                  placeholder="e.g. Full-Stack Developer"
                  value={title}
                  onChange={setTitle}
                />
              </div>
              <div>
                <label
                  htmlFor="import-job-company"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Company *
                </label>
                <Input
                  id="import-job-company"
                  placeholder="e.g. WalkReach Solutions"
                  value={company}
                  onChange={setCompany}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="import-job-location"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Location
                </label>
                <Input
                  id="import-job-location"
                  placeholder="e.g. Lagos, Nigeria · Remote"
                  value={location}
                  onChange={setLocation}
                />
              </div>
              <div>
                <p className="mb-1.5 text-caption-1-semibold text-text-secondary">
                  Work arrangement
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["ANY", "Any"],
                      ["REMOTE_ONLY", "Remote"],
                      ["HYBRID", "Hybrid"],
                      ["ONSITE", "On-site"],
                    ] as const
                  ).map(([val, label]) => (
                    <Button
                      key={val}
                      variant={remoteType === val ? "primary" : "secondary"}
                      size="small"
                      className="min-h-11"
                      onClick={() => setRemoteType(val)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="import-job-description"
                className="mb-1.5 block text-caption-1-semibold text-text-secondary"
              >
                Job description *
              </label>
              <textarea
                id="import-job-description"
                rows={7}
                placeholder="Paste the role responsibilities, requirements, and qualifications here..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              />
            </div>
          </ModalBody>
          <ModalFooter className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={isImporting}
              onClick={() => close()}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              leadingIcon={RiSparklingLine}
              className="min-h-11"
              disabled={isImporting || isFetchingPreview}
              onClick={() => void handleImport()}
            >
              {isImporting ? "Importing…" : "Import & tailor resume"}
            </Button>
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}
