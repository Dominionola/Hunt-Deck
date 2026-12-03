"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  RiAddLine,
  RiBriefcaseLine,
  RiCheckLine,
  RiEditLine,
  RiFileTextLine,
  RiKanbanView,
  RiLinkM,
  RiSparklingLine,
  RiUploadCloud2Line,
} from "@remixicon/react";
import { Chip } from "@/components/base/badges/chip";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@/components/base/modal/modal";
import { CompatibilityRating } from "@/components/application/compatibility-rating/compatibility-rating";
import { toast } from "@/components/base/toast/toast";
import { ImportExternalJobModal } from "@/features/jobs/components/ImportExternalJobModal";
import type {
  MasterResumeHealthSummary,
  QuickPickJob,
} from "@/services/tailor/loadResumeHub";
import type { PipelineApplication } from "@/features/applications/types";

interface ResumeHubClientProps {
  initialMasterResume: MasterResumeHealthSummary | null;
  tailoredApplications: PipelineApplication[];
  suggestedJobs: QuickPickJob[];
}

const panel = "rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6";

export function ResumeHubClient({
  initialMasterResume,
  tailoredApplications,
  suggestedJobs,
}: ResumeHubClientProps) {
  const router = useRouter();
  const [masterResume, setMasterResume] = useState(initialMasterResume);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [pickJobModalOpen, setPickJobModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Quick-edit Master Resume state
  const [summaryDraft, setSummaryDraft] = useState(
    initialMasterResume?.parsedData.summary ?? ""
  );
  const [skillsDraft, setSkillsDraft] = useState(
    (initialMasterResume?.parsedData.skills ?? []).join(", ")
  );
  const [locationDraft, setLocationDraft] = useState(
    initialMasterResume?.parsedData.location ?? ""
  );
  const [savingMaster, setSavingMaster] = useState(false);

  const openQuickEdit = () => {
    if (!masterResume) return;
    setSummaryDraft(masterResume.parsedData.summary ?? "");
    setSkillsDraft((masterResume.parsedData.skills ?? []).join(", "));
    setLocationDraft(masterResume.parsedData.location ?? "");
    setEditModalOpen(true);
  };

  const handleSaveMasterQuickEdit = async () => {
    if (!masterResume) return;
    const nextSkills = skillsDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const updatedParsedData = {
      ...masterResume.parsedData,
      summary: summaryDraft.trim(),
      location: locationDraft.trim() || undefined,
      skills: nextSkills,
    };

    setSavingMaster(true);
    try {
      const res = await fetch("/api/resumes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeId: masterResume.id,
          parsedData: updatedParsedData,
        }),
      });
      if (!res.ok) throw new Error("Could not save master resume changes.");

      setMasterResume({
        ...masterResume,
        updatedAt: new Date().toISOString(),
        parsedData: updatedParsedData,
      });
      setEditModalOpen(false);
      toast.success("Master Resume Updated", {
        description: "Future tailored resumes will inherit your updated summary and skills.",
      });
      router.refresh();
    } catch {
      toast.error("Update Failed", {
        description: "Could not save Master Resume changes. Please try again.",
      });
    } finally {
      setSavingMaster(false);
    }
  };

  const stageLabel: Record<string, { text: string; color: "lime" | "blue" | "soft" | "yellow" }> = {
    tailored: { text: "Tailored", color: "blue" },
    applied: { text: "Applied", color: "lime" },
    interviewing: { text: "Interviewing", color: "yellow" },
    offer: { text: "Offer", color: "lime" },
    saved: { text: "Saved", color: "soft" },
  };

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6 p-4 text-text-primary sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-separator-border pb-4">
        <div className="space-y-1.5">
          <h1 className="text-title-1-medium">Resume Hub</h1>
          <p className="max-w-2xl text-body-regular text-text-secondary">
            Audit and refine your baseline Master Resume first, then generate or manage tailored resumes for each target role.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            leadingIcon={RiLinkM}
            className="min-h-11"
            onClick={() => setImportModalOpen(true)}
          >
            Paste job URL / text
          </Button>
          <Button
            variant="primary"
            leadingIcon={RiAddLine}
            className="min-h-11"
            onClick={() => setPickJobModalOpen(true)}
          >
            Tailor for a job
          </Button>
        </div>
      </header>

      {/* Section 1: Master Resume */}
      <section aria-labelledby="master-resume-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="master-resume-heading" className="text-title-3-semibold">
            1. Master Resume (Baseline)
          </h2>
          {masterResume && (
            <span className="text-caption-1-regular text-text-tertiary">
              Updated {new Date(masterResume.updatedAt).toLocaleDateString()}
            </span>
          )}
        </div>

        {!masterResume ? (
          <div className={panel}>
            <h3 className="text-headline-medium">No Master Resume uploaded yet</h3>
            <p className="mt-2 max-w-xl text-body-regular text-text-secondary">
              Upload your baseline resume once so Hunt Deck can score its ATS health and tailor versions for every job you apply to.
            </p>
            <div className="mt-4">
              <ButtonLink
                href="/dashboard/resume"
                variant="primary"
                leadingIcon={RiUploadCloud2Line}
                className="min-h-11"
              >
                Upload Master Resume
              </ButtonLink>
            </div>
          </div>
        ) : (
          <div className={panel}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip variant="caption" color="blue">
                    Master Baseline
                  </Chip>
                  <Chip
                    variant="caption"
                    color={masterResume.audit.isAtsCompliant ? "lime" : "yellow"}
                  >
                    {masterResume.audit.isAtsCompliant
                      ? "ATS Format Compliant"
                      : `${masterResume.audit.violations.length} format checks`}
                  </Chip>
                </div>
                <h3 className="text-title-2-medium">
                  {masterResume.parsedData.fullName || masterResume.title}
                </h3>
                <p className="text-body-2-regular text-text-secondary">
                  {masterResume.parsedData.experience.length} roles ·{" "}
                  {masterResume.parsedData.skills.length} skills ·{" "}
                  {masterResume.quantifiedBullets}/{masterResume.totalBullets} bullets quantified
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  leadingIcon={RiEditLine}
                  className="min-h-11"
                  onClick={openQuickEdit}
                >
                  Quick edit baseline
                </Button>
                <ButtonLink
                  href="/dashboard/resume"
                  variant="secondary"
                  leadingIcon={RiUploadCloud2Line}
                  className="min-h-11"
                >
                  Full editor &amp; re-upload
                </ButtonLink>
              </div>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                <CompatibilityRating
                  score={masterResume.audit.overallScore}
                  label="Master ATS Health"
                  explanation="Baseline score across format compliance, section completeness, date integrity, and contact details—independent of any single job."
                />
                {masterResume.parsedData.summary && (
                  <p className="line-clamp-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5 text-body-2-regular text-text-secondary">
                    {masterResume.parsedData.summary}
                  </p>
                )}
              </div>

              <div className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                  Baseline checklist
                </p>
                <ul className="space-y-2 text-body-2-regular text-text-secondary">
                  <li className="flex items-start gap-2">
                    <RiCheckLine className="mt-0.5 size-4 shrink-0 text-foreground-icon-secondary" />
                    <span>
                      <strong>Contact info:</strong>{" "}
                      {masterResume.audit.contactInfoValid.hasEmail &&
                      masterResume.audit.contactInfoValid.hasPhone
                        ? "Email and phone verified"
                        : "Missing email or phone — update in baseline"}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <RiCheckLine className="mt-0.5 size-4 shrink-0 text-foreground-icon-secondary" />
                    <span>
                      <strong>Quantified impact:</strong>{" "}
                      {masterResume.quantifiedBullets} of {masterResume.totalBullets} experience bullets include numbers/metrics
                    </span>
                  </li>
                  {masterResume.audit.violations.slice(0, 2).map((v) => (
                    <li key={v.rule} className="flex items-start gap-2 text-text-primary">
                      <RiSparklingLine className="mt-0.5 size-4 shrink-0 text-foreground-icon-secondary" />
                      <span>
                        <strong>{v.rule}:</strong> {v.suggestion}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Tailored Resumes */}
      <section aria-labelledby="tailored-resumes-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="tailored-resumes-heading" className="text-title-3-semibold">
            2. Tailored Resumes ({tailoredApplications.length})
          </h2>
          <ButtonLink href="/dashboard/jobs" variant="ghost" className="min-h-11">
            Browse all jobs
          </ButtonLink>
        </div>

        {tailoredApplications.length === 0 ? (
          <div className={panel}>
            <h3 className="text-headline-medium">No tailored resumes yet</h3>
            <p className="mt-2 max-w-xl text-body-regular text-text-secondary">
              Pick any role from Job Discovery or paste an external job posting to generate a tailored resume and cover letter from your Master Resume.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                variant="primary"
                leadingIcon={RiAddLine}
                className="min-h-11"
                onClick={() => setPickJobModalOpen(true)}
              >
                Tailor for a job
              </Button>
              <ButtonLink
                href="/dashboard/jobs"
                variant="secondary"
                leadingIcon={RiBriefcaseLine}
                className="min-h-11"
              >
                Explore Job Discovery
              </ButtonLink>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {tailoredApplications.map((app) => {
              const badge = stageLabel[app.stage] ?? { text: app.stage, color: "soft" as const };
              return (
                <article key={app.id} className={panel}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-body-2-regular text-text-secondary">
                      {app.company} · {app.location}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip variant="caption" color={badge.color}>
                        {badge.text}
                      </Chip>
                      {app.coverLetterText && (
                        <Chip variant="caption" color="soft">
                          Cover letter
                        </Chip>
                      )}
                    </div>
                  </div>

                  <h3 className="mt-2 text-title-3-semibold">{app.role}</h3>

                  <CompatibilityRating
                    score={app.fitScore}
                    label="Tailored ATS match"
                    className="mt-3"
                  />

                  <div className="mt-4 flex flex-wrap gap-2">
                    {app.jobId ? (
                      <ButtonLink
                        href={`/dashboard/tailor/${encodeURIComponent(app.jobId)}`}
                        variant="primary"
                        leadingIcon={RiFileTextLine}
                        className="min-h-11"
                      >
                        Open Tailor Studio
                      </ButtonLink>
                    ) : null}
                    <ButtonLink
                      href="/dashboard/applications"
                      variant="secondary"
                      leadingIcon={RiKanbanView}
                      className="min-h-11"
                    >
                      View in CRM
                    </ButtonLink>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick-Edit Master Resume Modal */}
      <Modal isOpen={editModalOpen} onOpenChange={setEditModalOpen} size="lg">
        {({ close }) => (
          <>
            <ModalHeader
              icon={RiEditLine}
              title="Quick edit Master Resume"
              description="Fix your baseline summary, location, or skills here. For full experience bullet editing or PDF re-upload, open the full editor."
            />
            <ModalBody className="space-y-4">
              <div>
                <label
                  htmlFor="master-location"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Location
                </label>
                <Input
                  id="master-location"
                  placeholder="e.g. Lagos, Nigeria · Remote"
                  value={locationDraft}
                  onChange={setLocationDraft}
                />
              </div>
              <div>
                <label
                  htmlFor="master-skills"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Core skills (comma-separated)
                </label>
                <Input
                  id="master-skills"
                  placeholder="TypeScript, React, Next.js, PostgreSQL"
                  value={skillsDraft}
                  onChange={setSkillsDraft}
                />
              </div>
              <div>
                <label
                  htmlFor="master-summary"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Professional summary
                </label>
                <textarea
                  id="master-summary"
                  rows={5}
                  value={summaryDraft}
                  onChange={(e) => setSummaryDraft(e.target.value)}
                  className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                />
              </div>
            </ModalBody>
            <ModalFooter className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="secondary" className="min-h-11" onClick={() => close()}>
                Cancel
              </Button>
              <Button
                variant="primary"
                className="min-h-11"
                disabled={savingMaster}
                onClick={() => void handleSaveMasterQuickEdit()}
              >
                {savingMaster ? "Saving…" : "Save Master Resume"}
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* Pick a Job to Tailor Modal */}
      <Modal isOpen={pickJobModalOpen} onOpenChange={setPickJobModalOpen} size="lg">
        {({ close }) => (
          <>
            <ModalHeader
              icon={RiSparklingLine}
              title="Tailor a new resume"
              description="Choose a role from the catalog, paste any external job posting, or browse the full Job Discovery feed."
            />
            <ModalBody className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  leadingIcon={RiLinkM}
                  className="min-h-11"
                  onClick={() => {
                    close();
                    setImportModalOpen(true);
                  }}
                >
                  Paste external job URL / text
                </Button>
                <ButtonLink
                  href="/dashboard/jobs"
                  variant="secondary"
                  leadingIcon={RiBriefcaseLine}
                  className="min-h-11"
                >
                  Browse Job Discovery
                </ButtonLink>
              </div>

              <div className="space-y-2 pt-2">
                <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                  Recent roles in catalog
                </p>
                {suggestedJobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-secondary-default p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-body-2-medium text-text-primary">
                        {job.title}
                      </p>
                      <p className="truncate text-caption-1-regular text-text-secondary">
                        {job.company} · {job.location || "Remote"}
                      </p>
                    </div>
                    <ButtonLink
                      href={`/dashboard/tailor/${encodeURIComponent(job.id)}`}
                      variant="primary"
                      size="small"
                      className="min-h-11 shrink-0"
                    >
                      Tailor
                    </ButtonLink>
                  </div>
                ))}
              </div>
            </ModalBody>
            <ModalFooter>
              <Button variant="secondary" className="min-h-11" onClick={() => close()}>
                Close
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>

      <ImportExternalJobModal
        isOpen={importModalOpen}
        onOpenChange={setImportModalOpen}
      />
    </div>
  );
}
