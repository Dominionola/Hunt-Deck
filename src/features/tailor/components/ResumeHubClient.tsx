"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  RiAddLine,
  RiBriefcaseLine,
  RiCheckLine,
  RiDownloadLine,
  RiEditLine,
  RiFileTextLine,
  RiKanbanView,
  RiLinkM,
  RiSparklingLine,
  RiUploadCloud2Line,
} from "@remixicon/react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Chip } from "@/components/base/badges/chip";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { Checkbox } from "@/components/base/checkbox/checkbox";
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
import {
  condenseForOnePage,
  countQuantifiedBullets,
  evaluateResumeHireability,
  type WeakBulletFlag,
} from "@/services/parsing/hireabilityScorer";
import type { PipelineApplication } from "@/features/applications/types";
import { findDuplicateExperience, findDuplicateProject } from "@/lib/resumeEntries";
import type { EducationItem, ExperienceItem, ProjectItem } from "@/lib/validations/resume";

interface ResumeHubClientProps {
  initialMasterResume: MasterResumeHealthSummary | null;
  tailoredApplications: PipelineApplication[];
  suggestedJobs: QuickPickJob[];
}

const panel = "rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6";

const cloneExperience = (rows: ExperienceItem[] | undefined): ExperienceItem[] =>
  (rows ?? []).map((exp) => ({ ...exp, bullets: [...(exp.bullets ?? [])] }));

const cloneProjects = (rows: ProjectItem[] | undefined): ProjectItem[] =>
  (rows ?? []).map((project) => ({ ...project, technologies: [...(project.technologies ?? [])] }));

const cloneEducation = (rows: EducationItem[] | undefined): EducationItem[] =>
  (rows ?? []).map((edu) => ({ ...edu }));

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
  const [activeEditTab, setActiveEditTab] = useState<"basics" | "experience" | "projects" | "education">("basics");
  const [experienceDraft, setExperienceDraft] = useState<ExperienceItem[]>(() =>
    cloneExperience(initialMasterResume?.parsedData.experience)
  );
  const [projectsDraft, setProjectsDraft] = useState<ProjectItem[]>(() =>
    cloneProjects(initialMasterResume?.parsedData.projects)
  );
  const [educationDraft, setEducationDraft] = useState<EducationItem[]>(() =>
    cloneEducation(initialMasterResume?.parsedData.education)
  );
  const [savingMaster, setSavingMaster] = useState(false);
  // Synchronous in-flight guard: state updates are async, so two fast clicks
  // on "Add to Master Resume" could both pass the disabled check otherwise.
  const savingEntryRef = useRef(false);

  // Resume Coach (Guided Bullet & Summary Rewriter) state
  const [coachModalOpen, setCoachModalOpen] = useState(false);
  const [selectedWeakBullet, setSelectedWeakBullet] = useState<WeakBulletFlag | null>(null);
  const [metricContextDraft, setMetricContextDraft] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachSuggestion, setCoachSuggestion] = useState<{
    rewrittenBullet: string;
    followUpQuestion?: string;
    rationale: string;
  } | null>(null);
  const [summaryCoaching, setSummaryCoaching] = useState(false);

  // Bulk Auto-Improve & Diff Preview state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<{
    beforeScore: number;
    beforeTier: string;
    afterScore: number;
    afterTier: string;
    summaryChange: { before: string; after: string } | null;
    hiddenRoles: Array<{ idx: number; company: string; title: string }>;
    mergedRoleCount: number;
    condensedExperience: MasterResumeHealthSummary["parsedData"]["experience"];
    cleanedSkills: string[];
    bulletRewrites: Array<{
      roleIndex: number;
      bulletIndex: number;
      company: string;
      roleTitle: string;
      originalBullet: string;
      rewrittenBullet: string;
      followUpQuestion?: string;
      rationale: string;
    }>;
    projectRewrites: Array<{
      projectIndex: number;
      name: string;
      originalDescription: string;
      rewrittenDescription: string;
      rationale: string;
    }>;
  } | null>(null);
  const [applySummaryChecked, setApplySummaryChecked] = useState(true);
  const [applyCondenseChecked, setApplyCondenseChecked] = useState(true);
  const [selectedBulletKeys, setSelectedBulletKeys] = useState<Record<string, boolean>>({});
  const [selectedProjectKeys, setSelectedProjectKeys] = useState<Record<number, boolean>>({});
  const [exportingMaster, setExportingMaster] = useState<"pdf" | "docx" | null>(null);

  // Add Role / Project with AI Modal state
  const [addEntryModalOpen, setAddEntryModalOpen] = useState(false);
  const [entryType, setEntryType] = useState<"role" | "project">("project");
  const [entryTitle, setEntryTitle] = useState("");
  const [entryOrganization, setEntryOrganization] = useState("");
  const [entryStartDate, setEntryStartDate] = useState("");
  const [entryEndDate, setEntryEndDate] = useState("");
  const [entryIsCurrent, setEntryIsCurrent] = useState(true);
  const [entryUrl, setEntryUrl] = useState("");
  const [entryRawNotes, setEntryRawNotes] = useState("");
  const [draftingEntry, setDraftingEntry] = useState(false);
  const [draftedEntryPreview, setDraftedEntryPreview] = useState<{
    bullets?: string[];
    description?: string;
    technologies?: string[];
    extractedSkills?: string[];
    rationale: string;
  } | null>(null);

  const openQuickEdit = () => {
    if (!masterResume) return;
    setSummaryDraft(masterResume.parsedData.summary ?? "");
    setSkillsDraft((masterResume.parsedData.skills ?? []).join(", "));
    setLocationDraft(masterResume.parsedData.location ?? "");
    setExperienceDraft(cloneExperience(masterResume.parsedData.experience));
    setProjectsDraft(cloneProjects(masterResume.parsedData.projects));
    setEducationDraft(cloneEducation(masterResume.parsedData.education));
    setActiveEditTab("basics");
    setEditModalOpen(true);
  };

  const handleSaveMasterQuickEdit = async () => {
    if (!masterResume) return;
    const nextSkills = skillsDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const nextExperience = experienceDraft
      .map((exp) => ({
        ...exp,
        title: exp.title.trim(),
        company: exp.company.trim(),
        startDate: exp.startDate.trim(),
        endDate: exp.isCurrent ? undefined : exp.endDate?.trim() || undefined,
        bullets: exp.bullets.map((b) => b.trim()).filter(Boolean),
      }))
      .filter((exp) => exp.title.length > 0 && exp.company.length > 0);

    const nextProjects = projectsDraft
      .map((project) => ({
        ...project,
        name: project.name.trim(),
        description: project.description.trim(),
        url: project.url?.trim() ?? "",
        technologies: project.technologies.map((t) => t.trim()).filter(Boolean),
      }))
      .filter((project) => project.name.length > 0);

    const nextEducation = educationDraft
      .map((edu) => ({
        ...edu,
        institution: edu.institution.trim(),
        degree: edu.degree.trim(),
        fieldOfStudy: edu.fieldOfStudy?.trim() || undefined,
        graduationYear: edu.graduationYear?.trim() || undefined,
      }))
      .filter((edu) => edu.institution.length > 0);

    const updatedParsedData = {
      ...masterResume.parsedData,
      summary: summaryDraft.trim(),
      location: locationDraft.trim() || undefined,
      skills: nextSkills,
      experience: nextExperience,
      projects: nextProjects,
      education: nextEducation,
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

      const nextHireability = evaluateResumeHireability(updatedParsedData);
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(updatedParsedData);
      setMasterResume({
        ...masterResume,
        updatedAt: new Date().toISOString(),
        parsedData: updatedParsedData,
        hireability: nextHireability,
        quantifiedBullets,
        totalBullets,
      });
      setEditModalOpen(false);
      toast.success("Master Resume Updated", {
        description: "Future tailored resumes will inherit your updated baseline summary, skills, experience, projects, and education.",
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

  const openCoachForBullet = (flag?: WeakBulletFlag) => {
    const first = flag ?? masterResume?.hireability.weakBullets[0] ?? null;
    setSelectedWeakBullet(first);
    setMetricContextDraft("");
    setCoachSuggestion(null);
    setCoachModalOpen(true);
  };

  const handleRunBulletCoach = async () => {
    if (!selectedWeakBullet) return;
    setCoachLoading(true);
    try {
      const res = await fetch("/api/resumes/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "bullet",
          roleTitle: selectedWeakBullet.roleTitle,
          company: selectedWeakBullet.company,
          bullet: selectedWeakBullet.bullet,
          metricContext: metricContextDraft.trim() || undefined,
          parsedData: masterResume?.parsedData,
        }),
      });
      const data = (await res.json()) as {
        rewrittenBullet?: string;
        followUpQuestion?: string;
        rationale?: string;
        error?: string;
      };
      if (!res.ok || !data.rewrittenBullet) {
        throw new Error(data.error || "Could not rewrite bullet.");
      }
      setCoachSuggestion({
        rewrittenBullet: data.rewrittenBullet,
        followUpQuestion: data.followUpQuestion,
        rationale: data.rationale || "Improved action verb and clarity.",
      });
    } catch (err) {
      toast.error("Coach Unavailable", {
        description: err instanceof Error ? err.message : "Could not generate rewrite.",
      });
    } finally {
      setCoachLoading(false);
    }
  };

  const handleApplyCoachedBullet = async () => {
    if (!masterResume || !selectedWeakBullet || !coachSuggestion) return;
    const nextExperience = masterResume.parsedData.experience.map((exp, rIdx) => {
      if (rIdx !== selectedWeakBullet.roleIndex) return exp;
      return {
        ...exp,
        bullets: exp.bullets.map((b, bIdx) =>
          bIdx === selectedWeakBullet.bulletIndex ? coachSuggestion.rewrittenBullet : b
        ),
      };
    });
    const updatedParsedData = {
      ...masterResume.parsedData,
      experience: nextExperience,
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
      if (!res.ok) throw new Error("Could not save updated bullet.");

      const nextHireability = evaluateResumeHireability(updatedParsedData);
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(updatedParsedData);
      setMasterResume({
        ...masterResume,
        updatedAt: new Date().toISOString(),
        parsedData: updatedParsedData,
        hireability: nextHireability,
        quantifiedBullets,
        totalBullets,
      });

      const nextWeak = nextHireability.weakBullets[0] ?? null;
      setSelectedWeakBullet(nextWeak);
      setMetricContextDraft("");
      setCoachSuggestion(null);
      if (!nextWeak) setCoachModalOpen(false);
      toast.success("Bullet Upgraded", {
        description: `Hireability Rank updated to ${nextHireability.overallScore}/100 (${nextHireability.rankTier}).`,
      });
      router.refresh();
    } catch {
      toast.error("Save Failed", {
        description: "Could not save bullet to Master Resume.",
      });
    } finally {
      setSavingMaster(false);
    }
  };

  const handleCondenseOnePage = async () => {
    if (!masterResume) return;
    const condensed = condenseForOnePage(masterResume.parsedData);
    setSavingMaster(true);
    try {
      const res = await fetch("/api/resumes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeId: masterResume.id,
          parsedData: condensed,
        }),
      });
      if (!res.ok) throw new Error("Could not condense resume.");

      const nextHireability = evaluateResumeHireability(condensed);
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(condensed);
      setMasterResume({
        ...masterResume,
        updatedAt: new Date().toISOString(),
        parsedData: condensed,
        hireability: nextHireability,
        quantifiedBullets,
        totalBullets,
      });
      toast.success("Focused for 1 Page", {
        description: `Hidden older stub roles and cleaned skill qualifiers. Rank is now ${nextHireability.overallScore}/100.`,
      });
      router.refresh();
    } catch {
      toast.error("Update Failed", {
        description: "Could not condense Master Resume.",
      });
    } finally {
      setSavingMaster(false);
    }
  };

  const handleAutoImproveAll = async () => {
    if (!masterResume) return;
    setBulkLoading(true);
    try {
      const res = await fetch("/api/resumes/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "bulk",
          parsedData: masterResume.parsedData,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not generate improvements.");
      }

      if (
        data.alreadyOptimal ||
        ((data.bulletRewrites?.length ?? 0) === 0 &&
          (data.projectRewrites?.length ?? 0) === 0 &&
          !data.summaryChange &&
          (data.hiddenRoles?.length ?? 0) === 0 &&
          (data.mergedRoleCount ?? 0) === 0)
      ) {
        toast.success("Optimal Resume Reached", {
          description: `Your baseline scores ${data.beforeScore}/100 (${data.beforeTier}). No further rewrites needed—you're ready to tailor for jobs.`,
        });
        return;
      }

      const keys: Record<string, boolean> = {};
      for (const rw of data.bulletRewrites ?? []) {
        keys[`${rw.roleIndex}-${rw.bulletIndex}`] = true;
      }
      const projKeys: Record<number, boolean> = {};
      for (const pr of data.projectRewrites ?? []) {
        projKeys[pr.projectIndex] = true;
      }

      setBulkPreview({
        beforeScore: data.beforeScore,
        beforeTier: data.beforeTier,
        afterScore: data.afterScore,
        afterTier: data.afterTier,
        summaryChange: data.summaryChange ?? null,
        hiddenRoles: data.hiddenRoles ?? [],
        mergedRoleCount: data.mergedRoleCount ?? 0,
        condensedExperience: data.condensedExperience ?? masterResume.parsedData.experience,
        cleanedSkills: data.cleanedSkills ?? masterResume.parsedData.skills,
        bulletRewrites: data.bulletRewrites ?? [],
        projectRewrites: data.projectRewrites ?? [],
      });
      setApplySummaryChecked(Boolean(data.summaryChange));
      setApplyCondenseChecked(true);
      setSelectedBulletKeys(keys);
      setSelectedProjectKeys(projKeys);
      setBulkModalOpen(true);
    } catch (err) {
      toast.error("Auto-Improve Unavailable", {
        description: err instanceof Error ? err.message : "Could not generate resume improvements.",
      });
    } finally {
      setBulkLoading(false);
    }
  };

  const buildProposedParsedData = () => {
    if (!masterResume || !bulkPreview) return null;

    const baseExperience = applyCondenseChecked
      ? bulkPreview.condensedExperience
      : masterResume.parsedData.experience;

    const nextExperience = baseExperience.map((exp, rIdx) => {
      const nextBullets = exp.bullets.map((b, bIdx) => {
        const key = `${rIdx}-${bIdx}`;
        if (!selectedBulletKeys[key]) return b;
        const match = bulkPreview.bulletRewrites.find(
          (rw) => rw.roleIndex === rIdx && rw.bulletIndex === bIdx
        );
        return match ? match.rewrittenBullet : b;
      });

      return { ...exp, bullets: nextBullets };
    });

    const nextProjects = (masterResume.parsedData.projects ?? []).map((p, idx) => {
      if (!selectedProjectKeys[idx]) return p;
      const match = bulkPreview.projectRewrites.find((pr) => pr.projectIndex === idx);
      return match ? { ...p, description: match.rewrittenDescription } : p;
    });

    return {
      ...masterResume.parsedData,
      summary:
        applySummaryChecked && bulkPreview.summaryChange
          ? bulkPreview.summaryChange.after
          : masterResume.parsedData.summary,
      skills: applyCondenseChecked
        ? bulkPreview.cleanedSkills
        : masterResume.parsedData.skills,
      experience: nextExperience,
      projects: nextProjects,
    };
  };

  const liveBulkReport = (() => {
    const proposed = buildProposedParsedData();
    return proposed ? evaluateResumeHireability(proposed) : null;
  })();

  const handleApplyBulkImprovements = async () => {
    const updatedParsedData = buildProposedParsedData();
    if (!masterResume || !updatedParsedData) return;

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
      if (!res.ok) throw new Error("Could not save improvements.");

      const nextHireability = evaluateResumeHireability(updatedParsedData);
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(updatedParsedData);
      setMasterResume({
        ...masterResume,
        updatedAt: new Date().toISOString(),
        parsedData: updatedParsedData,
        hireability: nextHireability,
        quantifiedBullets,
        totalBullets,
      });
      setBulkModalOpen(false);
      toast.success("All Selected Improvements Applied", {
        description: `Hireability Rank updated to ${nextHireability.overallScore}/100 (${nextHireability.rankTier}).`,
      });
      router.refresh();
    } catch {
      toast.error("Save Failed", {
        description: "Could not save improvements to Master Resume.",
      });
    } finally {
      setSavingMaster(false);
    }
  };

  const handleDownloadMasterResume = async (format: "pdf" | "docx") => {
    if (!masterResume) return;
    setExportingMaster(format);
    try {
      const visibleRoles = (masterResume.parsedData.experience ?? []).filter((e) => !e.hidden);
      const visibleProjects = (masterResume.parsedData.projects ?? []).filter((p) => !p.hidden);
      const res = await fetch("/api/tailor/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: masterResume.parsedData.fullName || masterResume.title,
          email: masterResume.parsedData.email,
          phone: masterResume.parsedData.phone,
          location: masterResume.parsedData.location,
          linkedinUrl: masterResume.parsedData.linkedinUrl,
          summary: masterResume.parsedData.summary,
          skills: masterResume.parsedData.skills ?? [],
          projects: visibleProjects.map((p) => ({
            name: p.name,
            description: p.description,
            technologies: p.technologies,
            url: p.url,
          })),
          education: (masterResume.parsedData.education ?? []).map((ed) => ({
            institution: ed.institution,
            degree: ed.degree,
            graduationYear: ed.graduationYear,
          })),
          tailoredRoles: visibleRoles.map((r) => ({
            company: r.company,
            title: r.title,
            startDate: r.startDate,
            endDate: r.endDate,
            isCurrent: r.isCurrent,
            bullets: r.bullets,
          })),
          format,
        }),
      });
      if (!res.ok) throw new Error("Export failed.");

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      const base = (masterResume.parsedData.fullName || "resume")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "-");
      a.href = url;
      a.download = `${base}-resume.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Downloaded ${format.toUpperCase()}`, {
        description: "Exported your active Master Resume in ATS-safe format.",
      });
    } catch {
      toast.error("Download Failed", {
        description: `Could not export ${format.toUpperCase()} resume.`,
      });
    } finally {
      setExportingMaster(null);
    }
  };

  const openAddEntryModal = (defaultType: "role" | "project" = "project") => {
    setEntryType(defaultType);
    setEntryTitle("");
    setEntryOrganization("");
    setEntryStartDate("");
    setEntryEndDate("");
    setEntryIsCurrent(true);
    setEntryUrl("");
    setEntryRawNotes("");
    setDraftedEntryPreview(null);
    setAddEntryModalOpen(true);
  };

  const handleDraftEntryWithAi = async () => {
    if (!entryTitle.trim() || entryRawNotes.trim().length < 10) {
      toast.error("More Detail Needed", {
        description: "Enter a title and at least a short description of what you built or did.",
      });
      return;
    }
    setDraftingEntry(true);
    try {
      const res = await fetch("/api/resumes/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "draft_entry",
          entryType,
          title: entryTitle.trim(),
          organization: entryOrganization.trim() || undefined,
          startDate: entryStartDate.trim() || undefined,
          endDate: entryEndDate.trim() || undefined,
          isCurrent: entryIsCurrent,
          url: entryUrl.trim() || undefined,
          rawNotes: entryRawNotes.trim(),
          parsedData: masterResume?.parsedData,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not draft entry.");
      }
      setDraftedEntryPreview({
        bullets: data.bullets,
        description: data.description,
        technologies: data.technologies,
        extractedSkills: data.extractedSkills,
        rationale: data.rationale || "Formatted with X-Y-Z structure.",
      });
    } catch (err) {
      toast.error("AI Draft Unavailable", {
        description: err instanceof Error ? err.message : "Could not draft resume entry.",
      });
    } finally {
      setDraftingEntry(false);
    }
  };

  const handleSaveNewEntry = async () => {
    if (!masterResume || !draftedEntryPreview || savingEntryRef.current) return;

    // Never prepend a duplicate: adding the same project/role twice used to
    // silently create repeated entries (e.g. two "HuntDeck" projects).
    if (entryType === "project") {
      const name = entryTitle.trim();
      if (findDuplicateProject(masterResume.parsedData.projects ?? [], name)) {
        toast.error("Project Already Exists", {
          description: `"${name}" is already in your Master Resume. Edit or remove the existing entry instead.`,
        });
        return;
      }
    } else {
      const company = entryOrganization.trim() || "Independent";
      const title = entryTitle.trim();
      if (findDuplicateExperience(masterResume.parsedData.experience ?? [], company, title)) {
        toast.error("Role Already Exists", {
          description: `"${title}" at ${company} is already in your Master Resume. Edit the existing entry instead.`,
        });
        return;
      }
    }

    const existingSkills = masterResume.parsedData.skills ?? [];
    const addedSkills =
      entryType === "role"
        ? draftedEntryPreview.extractedSkills ?? []
        : draftedEntryPreview.technologies ?? [];
    const mergedSkills = [...existingSkills];
    for (const sk of addedSkills) {
      if (!mergedSkills.some((e) => e.toLowerCase() === sk.toLowerCase())) {
        mergedSkills.push(sk);
      }
    }

    const updatedParsedData =
      entryType === "role"
        ? {
            ...masterResume.parsedData,
            skills: mergedSkills,
            experience: [
              {
                company: entryOrganization.trim() || "Independent",
                title: entryTitle.trim(),
                startDate: entryStartDate.trim() || "January 2026",
                endDate: entryIsCurrent ? undefined : entryEndDate.trim() || undefined,
                isCurrent: entryIsCurrent,
                bullets: draftedEntryPreview.bullets ?? [],
              },
              ...(masterResume.parsedData.experience ?? []),
            ],
          }
        : {
            ...masterResume.parsedData,
            skills: mergedSkills,
            projects: [
              {
                name: entryTitle.trim(),
                description: draftedEntryPreview.description ?? "",
                technologies: draftedEntryPreview.technologies ?? [],
                url: entryUrl.trim() || undefined,
              },
              ...(masterResume.parsedData.projects ?? []),
            ],
          };

    savingEntryRef.current = true;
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
      if (!res.ok) throw new Error("Could not save new entry.");

      const nextHireability = evaluateResumeHireability(updatedParsedData);
      const { quantifiedBullets, totalBullets } = countQuantifiedBullets(updatedParsedData);
      setMasterResume({
        ...masterResume,
        updatedAt: new Date().toISOString(),
        parsedData: updatedParsedData,
        hireability: nextHireability,
        quantifiedBullets,
        totalBullets,
      });
      setAddEntryModalOpen(false);
      toast.success(entryType === "role" ? "Role Added" : "Project Added", {
        description: `Hireability Rank updated to ${nextHireability.overallScore}/100 (${nextHireability.rankTier}).`,
      });
      router.refresh();
    } catch {
      toast.error("Save Failed", {
        description: "Could not add entry to Master Resume.",
      });
    } finally {
      savingEntryRef.current = false;
      setSavingMaster(false);
    }
  };

  const handleDraftSummaryWithCoach = async () => {
    if (!masterResume) return;
    setSummaryCoaching(true);
    try {
      const res = await fetch("/api/resumes/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "summary",
          parsedData: masterResume.parsedData,
        }),
      });
      const data = (await res.json()) as { rewrittenSummary?: string; error?: string };
      if (!res.ok || !data.rewrittenSummary) {
        throw new Error(data.error || "Could not draft summary.");
      }
      setSummaryDraft(data.rewrittenSummary);
      toast.success("Summary Drafted", {
        description: "Review and save your metric-backed summary.",
      });
    } catch (err) {
      toast.error("Summary Coach Failed", {
        description: err instanceof Error ? err.message : "Could not generate summary.",
      });
    } finally {
      setSummaryCoaching(false);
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
                      ? `ATS Readable (${masterResume.audit.formatComplianceScore}%)`
                      : `${masterResume.audit.violations.length} ATS format checks`}
                  </Chip>
                  <Chip
                    variant="caption"
                    color={
                      masterResume.hireability.overallScore >= 85
                        ? "lime"
                        : masterResume.hireability.overallScore >= 70
                        ? "blue"
                        : "yellow"
                    }
                  >
                    {masterResume.hireability.rankTier} · {masterResume.hireability.overallScore}/100
                  </Chip>
                </div>
                <h3 className="text-title-2-medium">
                  {masterResume.parsedData.fullName || masterResume.title}
                </h3>
                <p className="text-body-2-regular text-text-secondary">
                  {masterResume.parsedData.experience.length} roles (~
                  {masterResume.hireability.estimatedYearsExperience} yrs) ·{" "}
                  {masterResume.parsedData.skills.length} skills ·{" "}
                  {masterResume.quantifiedBullets}/{masterResume.totalBullets} bullets quantified ·{" "}
                  {masterResume.hireability.recommendedPageCount}-page target
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  leadingIcon={RiAddLine}
                  className="min-h-11"
                  onClick={() => openAddEntryModal("project")}
                >
                  Add Role / Project
                </Button>
                <Button
                  variant="secondary"
                  leadingIcon={RiDownloadLine}
                  className="min-h-11"
                  disabled={exportingMaster !== null}
                  onClick={() => void handleDownloadMasterResume("pdf")}
                >
                  {exportingMaster === "pdf" ? "Exporting…" : "Download PDF"}
                </Button>
                <Button
                  variant="secondary"
                  leadingIcon={RiDownloadLine}
                  className="min-h-11"
                  disabled={exportingMaster !== null}
                  onClick={() => void handleDownloadMasterResume("docx")}
                >
                  {exportingMaster === "docx" ? "Exporting…" : "Download DOCX"}
                </Button>
                <Button
                  variant="secondary"
                  leadingIcon={RiEditLine}
                  className="min-h-11"
                  onClick={openQuickEdit}
                >
                  Quick edit
                </Button>
                <ButtonLink
                  href="/dashboard/resume"
                  variant="secondary"
                  leadingIcon={RiUploadCloud2Line}
                  className="min-h-11"
                >
                  Full editor
                </ButtonLink>
              </div>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                <CompatibilityRating
                  variant="breakdown"
                  score={masterResume.hireability.overallScore}
                  label={`Hireability Rank · ${masterResume.hireability.rankTier}`}
                  explanation="Recruiter-readiness score based on quantified impact, action-verb strength, role depth, conciseness, and summary clarity—separate from ATS parseability."
                  factors={[
                    {
                      label: "Impact & Metrics",
                      value: masterResume.hireability.dimensions.quantifiedImpact,
                      weight: "30%",
                    },
                    {
                      label: "Bullet Strength",
                      value: masterResume.hireability.dimensions.bulletStrength,
                      weight: "20%",
                    },
                    {
                      label: "Role & Project Depth",
                      value: masterResume.hireability.dimensions.roleAndProjectDepth,
                      weight: "20%",
                    },
                    {
                      label: "Conciseness",
                      value: masterResume.hireability.dimensions.concisenessAndFocus,
                      weight: "15%",
                    },
                    {
                      label: "Summary & Structure",
                      value: masterResume.hireability.dimensions.summaryAndStructure,
                      weight: "15%",
                    },
                  ]}
                />
                {masterResume.parsedData.summary && (
                  <p className="line-clamp-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5 text-body-2-regular text-text-secondary">
                    {masterResume.parsedData.summary}
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                <div className="space-y-2.5">
                  <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                    Priority improvements to reach 85+
                  </p>
                  <ul className="space-y-2.5 text-body-2-regular text-text-secondary">
                    <li className="flex items-start gap-2">
                      <RiCheckLine className="mt-0.5 size-4 shrink-0 text-foreground-icon-secondary" />
                      <span>
                        <strong>ATS Parseability:</strong>{" "}
                        {masterResume.audit.contactInfoValid.hasEmail &&
                        masterResume.audit.contactInfoValid.hasPhone
                          ? `Compliant (${masterResume.audit.formatComplianceScore}% readable) · Email & phone verified`
                          : "Missing email or phone — update in baseline"}
                      </span>
                    </li>
                    {masterResume.hireability.isOptimal ? (
                      <li className="flex items-start gap-2 text-text-primary">
                        <RiCheckLine className="mt-0.5 size-4 shrink-0 text-foreground-icon-secondary" />
                        <span>
                          <strong>Optimal Resume Reached:</strong> Your baseline hits{" "}
                          {masterResume.hireability.overallScore}/100 ({masterResume.hireability.rankTier}
                          ) with {masterResume.quantifiedBullets}/{masterResume.totalBullets} bullets
                          quantified. Ready to tailor for specific jobs or download PDF/DOCX.
                        </span>
                      </li>
                    ) : (
                      masterResume.hireability.topFixes.slice(0, 4).map((fix) => (
                        <li key={fix.id} className="flex items-start justify-between gap-2 text-text-primary">
                          <div className="flex items-start gap-2">
                            <RiSparklingLine className="mt-0.5 size-4 shrink-0 text-foreground-icon-secondary" />
                            <span>
                              <strong>{fix.title}:</strong>{" "}
                              <span className="text-text-secondary">{fix.detail}</span>
                            </span>
                          </div>
                          <Chip variant="caption" color="blue" className="shrink-0">
                            +{fix.potentialGain} pts
                          </Chip>
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                {!masterResume.hireability.isOptimal &&
                  (masterResume.hireability.weakBullets.length > 0 ||
                    masterResume.hireability.topFixes.length > 0) && (
                  <div className="flex flex-wrap gap-2 border-t border-separator-border pt-3">
                    <Button
                      variant="primary"
                      leadingIcon={RiSparklingLine}
                      className="min-h-11 flex-1 sm:flex-initial"
                      disabled={bulkLoading}
                      onClick={() => void handleAutoImproveAll()}
                    >
                      {bulkLoading ? "Preparing preview…" : "Auto-Improve All & Preview"}
                    </Button>
                    {masterResume.hireability.weakBullets.length > 0 && (
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        onClick={() => openCoachForBullet()}
                      >
                        Coach 1-by-1 ({masterResume.hireability.weakBullets.length})
                      </Button>
                    )}
                    {masterResume.hireability.topFixes.some(
                      (f) => f.id === "trim-to-one-page" || f.id === "remove-skill-qualifiers"
                    ) && (
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        disabled={savingMaster}
                        onClick={() => void handleCondenseOnePage()}
                      >
                        {savingMaster ? "Optimizing…" : "Optimize for 1 page"}
                      </Button>
                    )}
                    {bulkLoading && (
                      <div className="w-full pt-1">
                        <AgentThinking
                          variant="stars"
                          tone="accent"
                          label="Auditing bullets & preparing AI preview"
                        />
                      </div>
                    )}
                  </div>
                )}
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
              description="Edit your baseline summary, skills, experience, projects, and education here. For AI rewriting or PDF re-upload, open the full editor."
            />
            <ModalBody className="space-y-4">
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Resume sections">
                {(
                  [
                    ["basics", "Summary & skills"],
                    ["experience", `Experience (${experienceDraft.length})`],
                    ["projects", `Projects (${projectsDraft.length})`],
                    ["education", `Education (${educationDraft.length})`],
                  ] as const
                ).map(([tab, label]) => (
                  <Button
                    key={tab}
                    type="button"
                    size="small"
                    role="tab"
                    aria-selected={activeEditTab === tab}
                    variant={activeEditTab === tab ? "primary" : "secondary"}
                    className="min-h-11 sm:min-h-9"
                    onClick={() => setActiveEditTab(tab)}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              {activeEditTab === "basics" && (
                <>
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
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="master-summary"
                        className="block text-caption-1-semibold text-text-secondary"
                      >
                        Professional summary
                      </label>
                      <Button
                        type="button"
                        variant="secondary"
                        size="small"
                        leadingIcon={RiSparklingLine}
                        className="min-h-11 sm:min-h-9"
                        disabled={summaryCoaching}
                        onClick={() => void handleDraftSummaryWithCoach()}
                      >
                        {summaryCoaching ? "Drafting…" : "Draft metric-backed summary"}
                      </Button>
                    </div>
                    <textarea
                      id="master-summary"
                      rows={5}
                      value={summaryDraft}
                      onChange={(e) => setSummaryDraft(e.target.value)}
                      className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    />
                  </div>
                </>
              )}

              {activeEditTab === "experience" && (
                <div className="space-y-3">
                  {experienceDraft.length === 0 && (
                    <p className="text-body-2-regular text-text-tertiary">
                      No work roles found. Use “Add Role / Project” on the hub to add one, or add a blank role below.
                    </p>
                  )}
                  {experienceDraft.map((exp, idx) => (
                    <div
                      key={`quick-exp-${idx}`}
                      className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-caption-1-semibold text-text-secondary">
                          Role {idx + 1}
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="small"
                          className="min-h-11 sm:min-h-9"
                          onClick={() =>
                            setExperienceDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          id={`quick-exp-title-${idx}`}
                          label="Title"
                          value={exp.title}
                          onChange={(value) =>
                            setExperienceDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, title: value } : row))
                            )
                          }
                        />
                        <Input
                          id={`quick-exp-company-${idx}`}
                          label="Company"
                          value={exp.company}
                          onChange={(value) =>
                            setExperienceDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, company: value } : row))
                            )
                          }
                        />
                        <Input
                          id={`quick-exp-location-${idx}`}
                          label="Location"
                          value={exp.location ?? ""}
                          onChange={(value) =>
                            setExperienceDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, location: value || undefined } : row
                              )
                            )
                          }
                        />
                        <div className="grid grid-cols-2 gap-3">
                          <Input
                            id={`quick-exp-start-${idx}`}
                            label="Start"
                            value={exp.startDate}
                            onChange={(value) =>
                              setExperienceDraft((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, startDate: value } : row
                                )
                              )
                            }
                          />
                          <Input
                            id={`quick-exp-end-${idx}`}
                            label="End"
                            placeholder="Present"
                            isDisabled={exp.isCurrent}
                            value={exp.isCurrent ? "Present" : exp.endDate ?? ""}
                            onChange={(value) =>
                              setExperienceDraft((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, endDate: value } : row))
                              )
                            }
                          />
                        </div>
                      </div>
                      <Checkbox
                        id={`quick-exp-current-${idx}`}
                        checked={exp.isCurrent}
                        label="Current role"
                        onCheckedChange={(checked) =>
                          setExperienceDraft((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, isCurrent: checked } : row
                            )
                          )
                        }
                      />
                      <div>
                        <label
                          htmlFor={`quick-exp-bullets-${idx}`}
                          className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                        >
                          Bullets (one per line)
                        </label>
                        <textarea
                          id={`quick-exp-bullets-${idx}`}
                          rows={4}
                          value={exp.bullets.join("\n")}
                          onChange={(e) =>
                            setExperienceDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, bullets: e.target.value.split("\n") } : row
                              )
                            )
                          }
                          className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        />
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="secondary"
                    leadingIcon={RiAddLine}
                    className="min-h-11"
                    onClick={() =>
                      setExperienceDraft((prev) => [
                        ...prev,
                        { title: "", company: "", startDate: "", isCurrent: false, bullets: [""] },
                      ])
                    }
                  >
                    Add role
                  </Button>
                </div>
              )}

              {activeEditTab === "projects" && (
                <div className="space-y-3">
                  {projectsDraft.length === 0 && (
                    <p className="text-body-2-regular text-text-tertiary">
                      No projects found. Use “Add Role / Project” on the hub to add one, or add a blank project below.
                    </p>
                  )}
                  {projectsDraft.map((project, idx) => (
                    <div
                      key={`quick-project-${idx}`}
                      className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-caption-1-semibold text-text-secondary">
                          Project {idx + 1}
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="small"
                          className="min-h-11 sm:min-h-9"
                          onClick={() =>
                            setProjectsDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          id={`quick-project-name-${idx}`}
                          label="Project name"
                          value={project.name}
                          onChange={(value) =>
                            setProjectsDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, name: value } : row))
                            )
                          }
                        />
                        <Input
                          id={`quick-project-url-${idx}`}
                          label="URL"
                          placeholder="https://example.com"
                          value={project.url ?? ""}
                          onChange={(value) =>
                            setProjectsDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, url: value } : row))
                            )
                          }
                        />
                      </div>
                      <Input
                        id={`quick-project-tech-${idx}`}
                        label="Technologies (comma-separated)"
                        value={project.technologies.join(", ")}
                        onChange={(value) =>
                          setProjectsDraft((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, technologies: value.split(",").map((t) => t.trim()) }
                                : row
                            )
                          )
                        }
                      />
                      <div>
                        <label
                          htmlFor={`quick-project-desc-${idx}`}
                          className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                        >
                          Description
                        </label>
                        <textarea
                          id={`quick-project-desc-${idx}`}
                          rows={3}
                          value={project.description}
                          onChange={(e) =>
                            setProjectsDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, description: e.target.value } : row
                              )
                            )
                          }
                          className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        />
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="secondary"
                    leadingIcon={RiAddLine}
                    className="min-h-11"
                    onClick={() =>
                      setProjectsDraft((prev) => [
                        ...prev,
                        { name: "", description: "", technologies: [], url: "" },
                      ])
                    }
                  >
                    Add project
                  </Button>
                </div>
              )}

              {activeEditTab === "education" && (
                <div className="space-y-3">
                  {educationDraft.length === 0 && (
                    <p className="text-body-2-regular text-text-tertiary">
                      No education entries found. Add one below.
                    </p>
                  )}
                  {educationDraft.map((edu, idx) => (
                    <div
                      key={`quick-edu-${idx}`}
                      className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-caption-1-semibold text-text-secondary">
                          Education {idx + 1}
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="small"
                          className="min-h-11 sm:min-h-9"
                          onClick={() =>
                            setEducationDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          id={`quick-edu-institution-${idx}`}
                          label="Institution"
                          value={edu.institution}
                          onChange={(value) =>
                            setEducationDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, institution: value } : row
                              )
                            )
                          }
                        />
                        <Input
                          id={`quick-edu-degree-${idx}`}
                          label="Degree"
                          value={edu.degree}
                          onChange={(value) =>
                            setEducationDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, degree: value } : row))
                            )
                          }
                        />
                        <Input
                          id={`quick-edu-field-${idx}`}
                          label="Field of study"
                          value={edu.fieldOfStudy ?? ""}
                          onChange={(value) =>
                            setEducationDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, fieldOfStudy: value || undefined } : row
                              )
                            )
                          }
                        />
                        <Input
                          id={`quick-edu-year-${idx}`}
                          label="Graduation year"
                          value={edu.graduationYear ?? ""}
                          onChange={(value) =>
                            setEducationDraft((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, graduationYear: value || undefined } : row
                              )
                            )
                          }
                        />
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="secondary"
                    leadingIcon={RiAddLine}
                    className="min-h-11"
                    onClick={() =>
                      setEducationDraft((prev) => [{ institution: "", degree: "" }, ...prev])
                    }
                  >
                    Add education
                  </Button>
                </div>
              )}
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

      {/* Bulk Auto-Improve Review & Diff Preview Modal */}
      <Modal isOpen={bulkModalOpen} onOpenChange={setBulkModalOpen} size="lg">
        {({ close }) => (
          <>
            <ModalHeader
              icon={RiSparklingLine}
              title="Review Proposed Resume Improvements"
              description="Preview every change before saving. Uncheck anything you want to keep as-is."
            />
            <ModalBody className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
              {bulkPreview && (
                <>
                  {/* Before -> After Score Preview */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                    <div>
                      <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                        Projected Hireability Rank
                      </p>
                      <p className="mt-0.5 text-body-regular text-text-primary">
                        <strong>{bulkPreview.beforeScore}/100</strong> ({bulkPreview.beforeTier}) →{" "}
                        <strong>{liveBulkReport?.overallScore ?? bulkPreview.afterScore}/100</strong> (
                        {liveBulkReport?.rankTier ?? bulkPreview.afterTier})
                      </p>
                    </div>
                    <Chip variant="caption" color="lime">
                      +{Math.max(0, (liveBulkReport?.overallScore ?? bulkPreview.afterScore) - bulkPreview.beforeScore)} pts projected
                    </Chip>
                  </div>

                  {/* Summary Diff */}
                  {bulkPreview.summaryChange && (
                    <label className="block cursor-pointer space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={applySummaryChecked}
                          onChange={(e) => setApplySummaryChecked(e.target.checked)}
                          className="size-4 accent-current"
                        />
                        <span className="text-caption-1-semibold uppercase tracking-wide text-text-secondary">
                          Upgrade Professional Summary
                        </span>
                      </div>
                      {bulkPreview.summaryChange.before && (
                        <p className="text-body-2-regular text-text-tertiary line-through">
                          {bulkPreview.summaryChange.before}
                        </p>
                      )}
                      <p className="text-body-2-regular text-text-primary">
                        {bulkPreview.summaryChange.after}
                      </p>
                    </label>
                  )}

                  {/* 1-Page Condense, Merged Roles & Skill Qualifiers */}
                  {(bulkPreview.hiddenRoles.length > 0 || bulkPreview.mergedRoleCount > 0) && (
                    <label className="block cursor-pointer space-y-1.5 rounded-2xl border border-border-button-default bg-background-primary-default p-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={applyCondenseChecked}
                          onChange={(e) => setApplyCondenseChecked(e.target.checked)}
                          className="size-4 accent-current"
                        />
                        <span className="text-caption-1-semibold uppercase tracking-wide text-text-secondary">
                          1-Page Focus &amp; Role Consolidation
                        </span>
                      </div>
                      {bulkPreview.mergedRoleCount > 0 && (
                        <p className="text-body-2-regular text-text-secondary">
                          Merged {bulkPreview.mergedRoleCount} split role
                          {bulkPreview.mergedRoleCount === 1 ? "" : "s"} from the same organization into unified multi-bullet entries.
                        </p>
                      )}
                      {bulkPreview.hiddenRoles.length > 0 && (
                        <p className="text-body-2-regular text-text-secondary">
                          Hidden from active 1-page view (kept safely in Master Resume):{" "}
                          {bulkPreview.hiddenRoles.map((r) => `${r.title} (${r.company})`).join(", ")}
                        </p>
                      )}
                    </label>
                  )}

                  {/* Bullet-by-Bullet Diffs */}
                  {bulkPreview.bulletRewrites.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                        Bullet Upgrades ({bulkPreview.bulletRewrites.length})
                      </p>
                      {bulkPreview.bulletRewrites.map((rw) => {
                        const key = `${rw.roleIndex}-${rw.bulletIndex}`;
                        return (
                          <label
                            key={key}
                            className="block cursor-pointer space-y-1.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedBulletKeys[key])}
                                  onChange={(e) =>
                                    setSelectedBulletKeys((prev) => ({
                                      ...prev,
                                      [key]: e.target.checked,
                                    }))
                                  }
                                  className="size-4 accent-current"
                                />
                                <span className="text-caption-1-semibold text-text-secondary">
                                  {rw.roleTitle} · {rw.company}
                                </span>
                              </div>
                            </div>
                            <p className="text-body-2-regular text-text-tertiary line-through">
                              {rw.originalBullet}
                            </p>
                            <textarea
                              rows={2}
                              value={rw.rewrittenBullet}
                              onChange={(e) => {
                                const val = e.target.value;
                                setBulkPreview((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        bulletRewrites: prev.bulletRewrites.map((item) =>
                                          item.roleIndex === rw.roleIndex &&
                                          item.bulletIndex === rw.bulletIndex
                                            ? { ...item, rewrittenBullet: val }
                                            : item
                                        ),
                                      }
                                    : prev
                                );
                              }}
                              className="w-full rounded-xl border border-border-button-default bg-background-secondary-default px-3 py-2 text-body-2-regular text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                            />
                            <p className="text-caption-1-regular text-text-secondary">
                              {rw.rationale}
                            </p>
                            {rw.followUpQuestion && (
                              <p className="text-caption-1-regular text-text-tertiary">
                                Optional metric tip: {rw.followUpQuestion}
                              </p>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* Project Upgrades */}
                  {bulkPreview.projectRewrites.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                        Project Upgrades ({bulkPreview.projectRewrites.length})
                      </p>
                      {bulkPreview.projectRewrites.map((pr) => (
                        <label
                          key={pr.projectIndex}
                          className="block cursor-pointer space-y-1.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedProjectKeys[pr.projectIndex])}
                              onChange={(e) =>
                                setSelectedProjectKeys((prev) => ({
                                  ...prev,
                                  [pr.projectIndex]: e.target.checked,
                                }))
                              }
                              className="size-4 accent-current"
                            />
                            <span className="text-caption-1-semibold text-text-secondary">
                              {pr.name}
                            </span>
                          </div>
                          <p className="text-body-2-regular text-text-tertiary line-through">
                            {pr.originalDescription}
                          </p>
                          <p className="text-body-2-regular text-text-primary">
                            {pr.rewrittenDescription}
                          </p>
                        </label>
                      ))}
                    </div>
                  )}
                </>
              )}
            </ModalBody>
            <ModalFooter className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="secondary" className="min-h-11" onClick={() => close()}>
                Cancel
              </Button>
              <Button
                variant="primary"
                leadingIcon={RiCheckLine}
                className="min-h-11"
                disabled={savingMaster}
                onClick={() => void handleApplyBulkImprovements()}
              >
                {savingMaster ? "Applying…" : "Apply Selected Changes"}
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>

      {/* Add Role / Project with AI Modal */}
      <Modal isOpen={addEntryModalOpen} onOpenChange={setAddEntryModalOpen} size="lg">
        {({ close }) => (
          <>
            <ModalHeader
              icon={RiSparklingLine}
              title="Add Role or Project with AI"
              description="Describe what you built or worked on in plain English—AI formats it into recruiter-ready X-Y-Z bullets."
            />
            <ModalBody className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={entryType === "project" ? "primary" : "secondary"}
                  size="small"
                  className="min-h-11 flex-1"
                  onClick={() => {
                    setEntryType("project");
                    setDraftedEntryPreview(null);
                  }}
                >
                  Project
                </Button>
                <Button
                  type="button"
                  variant={entryType === "role" ? "primary" : "secondary"}
                  size="small"
                  className="min-h-11 flex-1"
                  onClick={() => {
                    setEntryType("role");
                    setDraftedEntryPreview(null);
                  }}
                >
                  Work Role
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="entry-title"
                    className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                  >
                    {entryType === "role" ? "Role Title" : "Project Name"}
                  </label>
                  <Input
                    id="entry-title"
                    placeholder={entryType === "role" ? "Full-Stack Developer" : "HuntDeck"}
                    value={entryTitle}
                    onChange={setEntryTitle}
                  />
                </div>
                {entryType === "role" ? (
                  <div>
                    <label
                      htmlFor="entry-org"
                      className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                    >
                      Company / Organization
                    </label>
                    <Input
                      id="entry-org"
                      placeholder="Acme Corp"
                      value={entryOrganization}
                      onChange={setEntryOrganization}
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="entry-url"
                      className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                    >
                      Project URL (optional)
                    </label>
                    <Input
                      id="entry-url"
                      placeholder="https://hunt-deck.dominionsamuelola.workers.dev"
                      value={entryUrl}
                      onChange={setEntryUrl}
                    />
                  </div>
                )}
              </div>

              {entryType === "role" && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="entry-start"
                      className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                    >
                      Start Date
                    </label>
                    <Input
                      id="entry-start"
                      placeholder="January 2026"
                      value={entryStartDate}
                      onChange={setEntryStartDate}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="entry-end"
                      className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                    >
                      End Date
                    </label>
                    <Input
                      id="entry-end"
                      placeholder="Present"
                      isDisabled={entryIsCurrent}
                      value={entryIsCurrent ? "Present" : entryEndDate}
                      onChange={setEntryEndDate}
                    />
                  </div>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 self-end pb-1 text-body-2-regular text-text-secondary">
                    <input
                      type="checkbox"
                      checked={entryIsCurrent}
                      onChange={(e) => setEntryIsCurrent(e.target.checked)}
                      className="size-4 accent-current"
                    />
                    Current role
                  </label>
                </div>
              )}

              <div>
                <label
                  htmlFor="entry-notes"
                  className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                >
                  Describe what you built, tools used, and any measurable results
                </label>
                <textarea
                  id="entry-notes"
                  rows={4}
                  placeholder="e.g. Built HuntDeck, an AI job search platform using Next.js, TypeScript, Prisma, PostgreSQL, Redis/BullMQ, and Cloudflare Workers. Implemented a 5-dimension Hireability scorer, PDF/DOCX export, and 3-pass ATS tailoring..."
                  value={entryRawNotes}
                  onChange={(e) => setEntryRawNotes(e.target.value)}
                  className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular text-text-primary placeholder:text-text-placeholder focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  leadingIcon={RiSparklingLine}
                  className="min-h-11"
                  disabled={draftingEntry}
                  onClick={() => void handleDraftEntryWithAi()}
                >
                  {draftingEntry ? "Drafting with AI…" : "Draft with AI"}
                </Button>
                {draftingEntry && (
                  <AgentThinking
                    variant="spin"
                    tone="accent"
                    label="Drafting structured experience"
                  />
                )}
              </div>

              {draftedEntryPreview && (
                <div className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                  <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                    AI-Formatted Preview (Editable)
                  </p>
                  {entryType === "role" && draftedEntryPreview.bullets ? (
                    <div className="space-y-2">
                      {draftedEntryPreview.bullets.map((b, idx) => (
                        <textarea
                          key={idx}
                          rows={2}
                          value={b}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftedEntryPreview((prev) =>
                              prev && prev.bullets
                                ? {
                                    ...prev,
                                    bullets: prev.bullets.map((item, i) =>
                                      i === idx ? val : item
                                    ),
                                  }
                                : prev
                            );
                          }}
                          className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-regular text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        />
                      ))}
                    </div>
                  ) : (
                    <textarea
                      rows={3}
                      value={draftedEntryPreview.description ?? ""}
                      onChange={(e) =>
                        setDraftedEntryPreview((prev) =>
                          prev ? { ...prev, description: e.target.value } : prev
                        )
                      }
                      className="w-full rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 text-body-2-regular text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    />
                  )}
                  <p className="text-caption-1-regular text-text-secondary">
                    {draftedEntryPreview.rationale}
                  </p>
                </div>
              )}
            </ModalBody>
            <ModalFooter className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="secondary" className="min-h-11" onClick={() => close()}>
                Cancel
              </Button>
              {draftedEntryPreview && (
                <Button
                  variant="primary"
                  leadingIcon={RiCheckLine}
                  className="min-h-11"
                  disabled={savingMaster}
                  onClick={() => void handleSaveNewEntry()}
                >
                  {savingMaster ? "Saving…" : "Add to Master Resume"}
                </Button>
              )}
            </ModalFooter>
          </>
        )}
      </Modal>

      <ImportExternalJobModal
        isOpen={importModalOpen}
        onOpenChange={setImportModalOpen}
      />

      {/* Guided Resume Bullet Coach Modal */}
      <Modal isOpen={coachModalOpen} onOpenChange={setCoachModalOpen} size="lg">
        {({ close }) => (
          <>
            <ModalHeader
              icon={RiSparklingLine}
              title="Upgrade Weak Bullets (X-Y-Z Coach)"
              description="Turn task descriptions into recruiter-ready impact bullets without inventing fake metrics."
            />
            <ModalBody className="space-y-4">
              {masterResume && masterResume.hireability.weakBullets.length > 0 ? (
                <>
                  <div className="space-y-1.5">
                    <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                      Flagged bullets ({masterResume.hireability.weakBullets.length})
                    </p>
                    <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pr-1">
                      {masterResume.hireability.weakBullets.slice(0, 6).map((item) => {
                        const isSelected =
                          selectedWeakBullet?.roleIndex === item.roleIndex &&
                          selectedWeakBullet?.bulletIndex === item.bulletIndex;
                        return (
                          <button
                            key={`${item.roleIndex}-${item.bulletIndex}`}
                            type="button"
                            onClick={() => {
                              setSelectedWeakBullet(item);
                              setCoachSuggestion(null);
                            }}
                            className={`min-h-11 rounded-xl border p-2.5 text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring ${
                              isSelected
                                ? "border-border-focus-ring bg-background-secondary-default"
                                : "border-border-button-default bg-background-primary-default hover:bg-background-secondary-hover"
                            }`}
                          >
                            <p className="text-caption-1-semibold text-text-secondary">
                              {item.roleTitle} · {item.company}
                            </p>
                            <p className="line-clamp-1 text-body-2-regular text-text-primary">
                              {item.bullet}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {selectedWeakBullet && (
                    <div className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
                      <div>
                        <p className="text-caption-1-semibold text-text-tertiary">
                          Why it was flagged
                        </p>
                        <p className="text-body-2-regular text-text-secondary">
                          {selectedWeakBullet.reason}
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="coach-metric-context"
                          className="mb-1.5 block text-caption-1-semibold text-text-secondary"
                        >
                          Add real scale or result (optional — e.g. 3 stores, 45% faster, 200+ users)
                        </label>
                        <Input
                          id="coach-metric-context"
                          placeholder="e.g. Containerized 3 services; cut local setup to 1 command"
                          value={metricContextDraft}
                          onChange={setMetricContextDraft}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <Button
                          variant="primary"
                          leadingIcon={RiSparklingLine}
                          className="min-h-11"
                          disabled={coachLoading}
                          onClick={() => void handleRunBulletCoach()}
                        >
                          {coachLoading ? "Rewriting…" : "Rewrite with AI"}
                        </Button>
                        {coachLoading && (
                          <AgentThinking
                            variant="wave"
                            tone="accent"
                            label="Rewriting bullet with X-Y-Z framing"
                          />
                        )}
                      </div>

                      {coachSuggestion && (
                        <div className="space-y-2 rounded-xl border border-border-button-default bg-background-primary-default p-3.5">
                          <p className="text-caption-1-semibold uppercase tracking-wide text-text-tertiary">
                            Suggested X-Y-Z Bullet
                          </p>
                          <p className="text-body-regular text-text-primary">
                            {coachSuggestion.rewrittenBullet}
                          </p>
                          <p className="text-caption-1-regular text-text-secondary">
                            {coachSuggestion.rationale}
                          </p>
                          {coachSuggestion.followUpQuestion && (
                            <p className="text-caption-1-regular text-text-tertiary">
                              Tip to add a metric: {coachSuggestion.followUpQuestion}
                            </p>
                          )}
                          <div className="pt-1">
                            <Button
                              variant="primary"
                              leadingIcon={RiCheckLine}
                              className="min-h-11"
                              disabled={savingMaster}
                              onClick={() => void handleApplyCoachedBullet()}
                            >
                              {savingMaster ? "Saving…" : "Apply to Master Resume"}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-body-regular text-text-secondary">
                  All experience bullets look strong and quantified.
                </p>
              )}
            </ModalBody>
            <ModalFooter>
              <Button variant="secondary" className="min-h-11" onClick={() => close()}>
                Close
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>
    </div>
  );
}
