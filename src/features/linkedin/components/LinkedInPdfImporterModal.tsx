"use client";

import React, { useState } from "react";
import {
  RiCheckLine,
  RiErrorWarningLine,
  RiFilePdfLine,
} from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { FileUpload } from "@/components/base/file-upload/file-upload";
import { ProgressBar } from "@/components/base/progress/progress";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@/components/base/modal/modal";
import { toast } from "@/components/base/toast/toast";
import type { RawLinkedInProfile } from "@/services/linkedin/profileScorer";

type ImporterState = "idle" | "dragging" | "uploading" | "review" | "error";

export interface ParsedLinkedInPdfResult {
  profile: RawLinkedInProfile;
  parsed: {
    name: string | null;
    headline: string | null;
    about: string | null;
    location: string | null;
    industry: string | null;
    openToWork: boolean;
    skills: string[];
    experience: Array<{ title: string; company: string; bullets: string[] }>;
    education: Array<{ school: string; degree?: string }>;
    certifications: Array<{ name: string; authority?: string }>;
  };
  pageCount: number;
  warnings: string[];
}

export interface LinkedInPdfImporterModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onProfileImported: (result: ParsedLinkedInPdfResult) => void;
}

export function LinkedInPdfImporterModal({
  isOpen,
  onOpenChange,
  onProfileImported,
}: LinkedInPdfImporterModalProps) {
  const [status, setStatus] = useState<ImporterState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [parsedResult, setParsedResult] = useState<ParsedLinkedInPdfResult | null>(null);

  const resetState = () => {
    setStatus("idle");
    setError(null);
    setFileName("");
    setParsedResult(null);
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      resetState();
    }
    onOpenChange(open);
  };

  const handleFile = async (file: File) => {
    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");

    if (!isPdf) {
      setStatus("error");
      setError("Please upload a LinkedIn PDF export (.pdf).");
      return;
    }

    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setStatus("error");
      setError("PDF file must be non-empty and under 10 MB.");
      return;
    }

    setFileName(file.name);
    setError(null);
    setStatus("uploading");

    try {
      const formData = new FormData();
      formData.append("pdfFile", file);

      const response = await fetch("/api/linkedin/parse-pdf", {
        method: "POST",
        credentials: "include",
        body: formData,
      });

      const data = (await response.json().catch(() => null)) as
        | (ParsedLinkedInPdfResult & { error?: string })
        | null;

      if (!response.ok || !data || !data.profile) {
        throw new Error(
          data?.error ?? `Failed to parse LinkedIn PDF (${response.status})`,
        );
      }

      setParsedResult(data);
      setStatus("review");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to parse the LinkedIn PDF.";
      setStatus("error");
      setError(message);
      toast.error("LinkedIn PDF import failed", { description: message });
    }
  };

  const handleApply = () => {
    if (!parsedResult) return;
    onProfileImported(parsedResult);
    toast.success("LinkedIn PDF imported", {
      description: "Profile readiness score and recommendations updated.",
    });
    handleOpenChange(false);
  };

  return (
    <Modal isOpen={isOpen} onOpenChange={handleOpenChange} size="lg">
      {({ close }) => (
        <>
          <ModalHeader
            icon={RiFilePdfLine}
            title="Import LinkedIn PDF Export"
            description="On LinkedIn: open your profile, click Resources (or More), and choose Save to PDF. Parsed in memory and never posted to LinkedIn."
          />

          <ModalBody className="space-y-4">
            {(status === "idle" || status === "dragging") && (
              <FileUpload
                allowedExtensions={["pdf"]}
                maxBytes={10 * 1024 * 1024}
                renderFileIcon={() => (
                  <RiFilePdfLine className="size-6 shrink-0 text-accent-500" aria-hidden="true" />
                )}
                onUploadComplete={(file) => void handleFile(file)}
              />
            )}

            {status === "uploading" && (
              <div
                aria-busy="true"
                className="flex min-h-48 flex-col items-center justify-center gap-4 rounded-2xl border border-separator-border bg-background-secondary-default p-6 text-center"
              >
                <AgentThinking
                  variant="spin"
                  tone="accent"
                  label={`Extracting sections from ${fileName}`}
                />
                <ProgressBar
                  isIndeterminate
                  aria-label="Parsing LinkedIn PDF"
                  size="md"
                  className="max-w-xs"
                />
                <p className="text-caption-1-regular text-text-tertiary">
                  Splitting Headline, About, Experience, and Top Skills in memory.
                </p>
              </div>
            )}

            {status === "error" && (
              <div className="space-y-4 rounded-2xl border border-border-error-default bg-background-secondary-default p-5">
                <div className="flex items-start gap-3">
                  <RiErrorWarningLine
                    className="mt-0.5 size-5 shrink-0 text-text-error-primary"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-body-medium text-text-primary">
                      Could not read {fileName || "PDF"}
                    </p>
                    <p className="text-body-2-regular text-text-error-primary">
                      {error ?? "Unknown error while parsing PDF."}
                    </p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  onClick={resetState}
                >
                  Try another PDF
                </Button>
              </div>
            )}

            {status === "review" && parsedResult && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default p-4">
                  <div className="flex items-center gap-2">
                    <RiCheckLine
                      className="size-5 text-accent-600"
                      aria-hidden="true"
                    />
                    <span className="text-body-medium text-text-primary">
                      Extracted from {fileName} ({parsedResult.pageCount}{" "}
                      {parsedResult.pageCount === 1 ? "page" : "pages"})
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip variant="caption" color="soft">
                      {parsedResult.parsed.skills.length} skills
                    </Chip>
                    <Chip variant="caption" color="soft">
                      {parsedResult.parsed.experience.length} roles
                    </Chip>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-separator-border bg-background-primary-default p-4">
                  <div>
                    <p className="text-caption-1-semibold uppercase text-text-tertiary">
                      Detected Headline
                    </p>
                    <p className="mt-1 text-body-medium text-text-primary">
                      {parsedResult.parsed.headline || "Not detected"}
                    </p>
                  </div>

                  <div>
                    <p className="text-caption-1-semibold uppercase text-text-tertiary">
                      Detected Summary / About
                    </p>
                    <p className="mt-1 line-clamp-4 text-body-2-regular text-text-secondary">
                      {parsedResult.parsed.about || "No About section detected."}
                    </p>
                  </div>
                </div>

                {parsedResult.warnings.length > 0 && (
                  <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3 text-caption-1-regular text-text-secondary">
                    <p className="font-semibold text-text-primary">
                      Extraction notes:
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 ps-5">
                      {parsedResult.warnings.map((warning, index) => (
                        <li key={index}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </ModalBody>

          <ModalFooter>
            <Button
              variant="secondary"
              className="min-h-11"
              onClick={() => {
                resetState();
                close();
              }}
            >
              Cancel
            </Button>
            {status === "review" && (
              <Button
                variant="primary"
                className="min-h-11"
                leadingIcon={RiCheckLine}
                onClick={handleApply}
              >
                Apply to Optimizer
              </Button>
            )}
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}
