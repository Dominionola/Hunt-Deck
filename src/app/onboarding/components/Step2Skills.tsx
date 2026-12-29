"use client";

import React, { useState } from "react";
import {
  X,
  Plus,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  WarningCircle,
} from "@phosphor-icons/react";
import type {
  Step2SkillsInput,
  SkillItem,
  SkillCategory,
} from "@/lib/validations/onboarding";
import type { ResumeParsedData } from "@/lib/validations/resume";

interface Step2SkillsProps {
  initialData?: Partial<Step2SkillsInput>;
  parsedResume?: ResumeParsedData;
  onBack: () => void;
  onComplete: (data: Step2SkillsInput) => void;
}

const CATEGORIES: SkillCategory[] = [
  "Domains",
  "Languages",
  "Frameworks",
  "Cloud",
  "Methodologies",
];

const CATEGORY_LABELS: Record<SkillCategory, string> = {
  Domains: "Core Skills & Domains",
  Languages: "Tools & Languages",
  Frameworks: "Software & Frameworks",
  Cloud: "Platforms & Cloud",
  Methodologies: "Workflows & Methods",
};

export function Step2Skills({ initialData, parsedResume, onBack, onComplete }: Step2SkillsProps) {
  const [skills, setSkills] = useState<SkillItem[]>(
    initialData?.skills && initialData.skills.length > 0
      ? initialData.skills
      : []
  );
  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillCategory, setNewSkillCategory] = useState<SkillCategory>("Domains");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const verifiedSkillsCount = skills.filter((s) => s.isVerified).length;

  const handleToggleVerify = (name: string) => {
    setErrorMessage(null);
    setSkills((prev) =>
      prev.map((s) => (s.name === name ? { ...s, isVerified: !s.isVerified } : s))
    );
  };

  const handleRemoveSkill = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setErrorMessage(null);
    setSkills((prev) => prev.filter((s) => s.name !== name));
  };

  const handleAddSkill = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSkillName.trim();
    if (!trimmed) return;

    if (skills.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMessage(`"${trimmed}" is already in your skills list.`);
      return;
    }

    setSkills((prev) => [
      ...prev,
      {
        name: trimmed,
        category: newSkillCategory,
        isVerified: true,
      },
    ]);
    setNewSkillName("");
    setErrorMessage(null);
  };

  const handleNext = () => {
    const verified = skills.filter((s) => s.isVerified);
    if (verified.length < 3) {
      setErrorMessage("Please keep at least 3 verified skills active to tune job matching.");
      return;
    }

    onComplete({
      skills: verified,
    });
  };

  return (
    <div className="w-full">
      {/* Editorial Headline */}
      <div className="text-center mb-8">
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#16213A] tracking-tight mb-2">
          Review your skills,{" "}
          <span className="font-serif italic font-normal text-[#16213A]">
            make them yours.
          </span>
        </h1>
        <p className="text-sm text-[#5B6478] max-w-lg mx-auto">
          Review the skills extracted from your document. Remove anything incorrect and add any missing skills below.
        </p>
      </div>

      {/* Main Elevated Card */}
      <div className="bg-white border border-[#E5E1D8] rounded-2xl p-6 sm:p-8 shadow-xs space-y-8">
        {/* ATS Health Gauge Banner */}
        <div className="bg-[#FAF7F0] border border-[#E5E1D8] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-[#2D5F8A]/10 border border-[#2D5F8A]/20 flex items-center justify-center text-[#2D5F8A] font-bold text-lg font-mono">
              {verifiedSkillsCount}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-[#16213A]">
                  Skills for your profile
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                  Review required
                </span>
              </div>
              <p className="text-xs text-[#5B6478] mt-0.5">
                Confirm these skills before saving. No ATS score has been calculated.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#2D5F8A] bg-white px-3.5 py-2 rounded-lg border border-[#E5E1D8] shadow-2xs">
            <ShieldCheck size={16} weight="fill" />
            <span>{verifiedSkillsCount} Active Verified Skills</span>
          </div>
        </div>

        {parsedResume && (
          <details className="rounded-xl border border-[#E5E1D8] bg-[#FAF7F0]/60 p-4 text-body-regular text-text-primary">
            <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-[#16213A] select-none">
              <span>
                Imported resume preview
                {parsedResume.fullName ? ` · ${parsedResume.fullName}` : ""}
              </span>
              <span className="text-xs font-medium text-[#2D5F8A]">
                {parsedResume.experience.length} role{parsedResume.experience.length === 1 ? "" : "s"} · Show / Hide
              </span>
            </summary>
            <div className="mt-3 space-y-2 border-t border-[#E5E1D8] pt-3 text-xs text-[#5B6478]">
              {!!parsedResume.extractionWarnings?.length && (
                <p role="status" className="text-amber-800">
                  Some contact details or links could not be validated. Check these against your original PDF before using your profile.
                </p>
              )}
              <p className="font-medium text-[#16213A]">
                {parsedResume.fullName || "Name not found"} · {parsedResume.email || "Email not found"}
              </p>
              {[parsedResume.phone, parsedResume.location].filter(Boolean).length > 0 && (
                <p>{[parsedResume.phone, parsedResume.location].filter(Boolean).join(" · ")}</p>
              )}
              {parsedResume.summary && <p>{parsedResume.summary}</p>}
              {parsedResume.experience.map((role, i) => (
                <div key={i} className="pt-1">
                  <p className="font-semibold text-[#16213A]">
                    {role.title} · {role.company} · {role.startDate} – {role.isCurrent ? "Present" : role.endDate || "End date not found"}
                  </p>
                  <ul className="mt-1 list-disc ps-5 space-y-0.5">
                    {role.bullets.map((bullet, j) => <li key={j}>{bullet}</li>)}
                  </ul>
                </div>
              ))}
              {parsedResume.education.map((item, i) => (
                <p key={i}>{item.institution} · {item.degree} · {item.fieldOfStudy} · {item.graduationYear}</p>
              ))}
              {parsedResume.projects.map((project, i) => (
                <p key={i}>{project.name} · {project.description} · {project.technologies.join(", ")}</p>
              ))}
            </div>
          </details>
        )}
        {skills.length === 0 && <p role="status" className="text-body-regular text-text-secondary">No skills found yet. Add at least three of your skills below.</p>}

        {/* Categorized Skills Cloud */}
        <div className="space-y-6">
          {CATEGORIES.map((cat) => {
            const catSkills = skills.filter((s) => s.category === cat);
            if (catSkills.length === 0) return null;

            return (
              <div key={cat} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5B6478]">
                    {CATEGORY_LABELS[cat]}
                  </h3>
                  <span className="text-[11px] text-[#5B6478]">
                    {catSkills.filter((s) => s.isVerified).length} active
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {catSkills.map((skill) => (
                    <button
                      key={skill.name}
                      type="button"
                      onClick={() => handleToggleVerify(skill.name)}
                      className={`group flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        skill.isVerified
                          ? "bg-[#16213A] text-white shadow-xs"
                          : "bg-[#FFFFFF] border border-[#E5E1D8] text-[#5B6478] hover:border-[#2D5F8A]/40 opacity-60"
                      }`}
                    >
                      <span>{skill.name}</span>
                      <span
                        onClick={(e) => handleRemoveSkill(skill.name, e)}
                        className={`p-0.5 rounded-full transition-colors ${
                          skill.isVerified
                            ? "hover:bg-white/20 text-white/70 hover:text-white"
                            : "hover:bg-[#E5E1D8] text-[#5B6478]"
                        }`}
                        title="Remove skill"
                      >
                        <X size={12} weight="bold" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Quick Add Skill Form */}
        <div className="pt-2 border-t border-[#E5E1D8]">
          <form
            onSubmit={handleAddSkill}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              type="text"
              value={newSkillName}
              onChange={(e) => setNewSkillName(e.target.value)}
              placeholder="Add another competency (e.g. Figma, SQL, Product Strategy)..."
              className="flex-1 px-3.5 py-2 text-xs bg-[#FFFFFF] border border-[#E5E1D8] rounded-xl text-[#16213A] placeholder-[#5B6478]/50 focus:outline-none focus:ring-2 focus:ring-[#2D5F8A]/20 focus:border-[#2D5F8A]"
            />
            <select
              value={newSkillCategory}
              onChange={(e) => setNewSkillCategory(e.target.value as SkillCategory)}
              className="px-3 py-2 text-xs bg-[#FFFFFF] border border-[#E5E1D8] rounded-xl text-[#16213A] focus:outline-none focus:border-[#2D5F8A]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!newSkillName.trim()}
              className="px-4 py-2 bg-[#2D5F8A] hover:bg-[#234b6e] disabled:opacity-40 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-all"
            >
              <Plus size={14} weight="bold" />
              <span>Add</span>
            </button>
          </form>
        </div>

        {/* Error Message */}
        {errorMessage && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700">
            <WarningCircle size={16} weight="fill" className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Action Controls */}
        <div className="pt-4 flex items-center justify-between gap-4 border-t border-[#E5E1D8]">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-5 py-2.5 rounded-full border border-[#E5E1D8] bg-[#FFFFFF] text-xs font-semibold text-[#16213A] hover:bg-[#FAF7F0] active:scale-[0.98] flex items-center gap-1.5 transition-all"
          >
            <ArrowLeft size={14} weight="bold" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={handleNext}
            className="min-h-[46px] px-7 py-3 rounded-full bg-[#16213A] hover:bg-[#0D1527] active:scale-[0.98] text-white text-sm font-semibold flex items-center gap-2 shadow-sm transition-all"
          >
            <span>Confirm Skills &amp; Set Targets</span>
            <ArrowRight size={14} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  );
}
