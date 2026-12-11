"use client";

import React, { useState } from "react";
import { RiCheckLine, RiFilePdf2Line } from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Chip } from "@/components/base/badges/chip";
import { FileUpload, formatFileSize } from "@/components/base/file-upload/file-upload";
import { ProgressBar } from "@/components/base/progress/progress";

interface ResumeDropzoneProps {
  onFileAccepted: (file: File) => void;
  isLoading?: boolean;
}

export function ResumeDropzone({ onFileAccepted, isLoading = false }: ResumeDropzoneProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border-button-default bg-background-secondary-default p-8 text-center sm:p-10">
        <AgentThinking
          variant="spin"
          tone="accent"
          label="Analyzing document & extracting career entities"
        />
        <ProgressBar
          isIndeterminate
          aria-label="Parsing resume and generating embeddings"
          size="md"
          className="max-w-sm"
        />
        <p className="text-caption-1-regular text-text-secondary">
          Decomposing skills, verifying dates, and preparing 1,024-dim vector embeddings.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      <FileUpload
        allowedExtensions={["pdf", "docx", "txt"]}
        maxBytes={10 * 1024 * 1024}
        renderFileIcon={() => (
          <RiFilePdf2Line className="size-6 shrink-0 text-accent-500" aria-hidden="true" />
        )}
        onUploadComplete={(file) => {
          setSelectedFile(file);
          onFileAccepted(file);
        }}
      />

      {selectedFile && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default px-4 py-2.5">
          <span className="truncate text-body-2-medium text-text-primary">
            {selectedFile.name} · {formatFileSize(selectedFile.size)}
          </span>
          <Chip variant="caption" color="lime" className="inline-flex items-center gap-1">
            <RiCheckLine className="size-3.5" aria-hidden="true" />
            Ready for analysis
          </Chip>
        </div>
      )}
    </div>
  );
}
