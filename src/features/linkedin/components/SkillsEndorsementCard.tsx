"use client";

import React, { useMemo, useState } from "react";
import { RiCheckLine, RiFileCopyLine, RiShieldCheckLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import { Chip } from "@/components/base/badges/chip";
import { toast } from "@/components/base/toast/toast";
import type { RawLinkedInProfile } from "@/services/linkedin/profileScorer";
import { analyzeSkillsGap } from "@/services/linkedin/skillsEndorsementAnalyzer";

export interface SkillsEndorsementCardProps {
  profile: RawLinkedInProfile;
  /** Verified skills from the user's Master Resume for gap detection. */
  resumeSkills?: string[];
}

export function SkillsEndorsementCard({
  profile,
  resumeSkills,
}: SkillsEndorsementCardProps) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const profileSkillNames = useMemo(
    () => (profile.skills ?? []).map((s) => s.name.trim()).filter(Boolean),
    [profile.skills],
  );

  const verifiedResumeSkills = useMemo(
    () =>
      resumeSkills && resumeSkills.length > 0
        ? resumeSkills
        : profileSkillNames,
    [resumeSkills, profileSkillNames],
  );

  const report = useMemo(
    () => analyzeSkillsGap(profileSkillNames, verifiedResumeSkills),
    [profileSkillNames, verifiedResumeSkills],
  );

  const top3Pinned = useMemo(() => {
    if (profileSkillNames.length === 0) return report.top3RecommendedPinned;
    // Prefer skills the user actually has on their profile/resume first
    const endorsedFirst = [...(profile.skills ?? [])]
      .sort((a, b) => (b.endorsementsCount ?? 0) - (a.endorsementsCount ?? 0))
      .map((s) => s.name.trim())
      .filter(Boolean);
    const merged = Array.from(
      new Set([...report.top3RecommendedPinned, ...endorsedFirst]),
    );
    return merged.slice(0, 3);
  }, [profile.skills, profileSkillNames.length, report.top3RecommendedPinned]);

  const missingFromLinkedIn = useMemo(() => {
    const onProfile = new Set(profileSkillNames.map((s) => s.toLowerCase()));
    return verifiedResumeSkills.filter((s) => !onProfile.has(s.toLowerCase()));
  }, [profileSkillNames, verifiedResumeSkills]);

  const handleCopy = (index: number, message: string) => {
    void navigator.clipboard.writeText(message);
    setCopiedIndex(index);
    toast.success("Endorsement request copied", {
      description: "Ready to paste in a LinkedIn message.",
    });
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  if (profileSkillNames.length === 0 && verifiedResumeSkills.length === 0) {
    return (
      <section className="rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-xs sm:p-8">
        <h2 className="text-title-2-medium text-text-primary">
          Skills &amp; Endorsements
        </h2>
        <p className="mt-2 text-body-regular text-text-secondary">
          No skills found yet. Import your LinkedIn PDF or add skills to your
          Master Resume to get Top-3 pinned recommendations.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-5 rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-xs sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-title-2-medium text-text-primary">
            Skills &amp; Endorsement Strategy
          </h2>
          <p className="mt-1 text-body-2-regular text-text-secondary">
            {profileSkillNames.length} skills detected
            {profileSkillNames.length < 10
              ? ` — add ${10 - profileSkillNames.length} more to hit the 10+ recruiter benchmark.`
              : " — meets the 10+ skills benchmark."}
          </p>
        </div>

        <Chip
          variant="caption"
          color={profileSkillNames.length >= 10 ? "lime" : "yellow"}
        >
          {profileSkillNames.length}/10+ skills
        </Chip>
      </div>

      {/* Top-3 Recommended Pinned Skills */}
      <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-4">
        <div className="flex items-center gap-2 text-body-medium text-text-primary">
          <RiShieldCheckLine className="size-5 shrink-0 text-accent-600" aria-hidden="true" />
          <span>Recommended Top 3 Pinned Skills</span>
        </div>
        <p className="mt-1 text-caption-1-regular text-text-secondary">
          Pin these at the top of your LinkedIn Skills section for recruiter search weighting:
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {top3Pinned.map((skill) => (
            <Chip key={skill} variant="bold" color="blue">
              {skill}
            </Chip>
          ))}
        </div>
      </div>

      {/* Missing Resume Skills to Add */}
      {missingFromLinkedIn.length > 0 && (
        <div className="space-y-2">
          <p className="text-caption-1-semibold uppercase text-text-tertiary">
            Verified in Resume — Add to LinkedIn
          </p>
          <div className="flex flex-wrap gap-1.5">
            {missingFromLinkedIn.slice(0, 12).map((skill) => (
              <Chip key={skill} variant="caption" color="soft">
                + {skill}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {/* Colleague Endorsement Request Templates */}
      <div className="space-y-3 border-t border-separator-border pt-4">
        <p className="text-caption-1-semibold uppercase text-text-tertiary">
          1-Click Endorsement Outreach Templates
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {report.endorsementTemplates.map((template, idx) => (
            <div
              key={template.relationship}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4"
            >
              <div className="space-y-1.5">
                <span className="text-caption-1-semibold uppercase text-accent-600">
                  {template.relationship.replace("_", " ")}
                </span>
                <p className="text-body-2-regular text-text-primary">
                  &ldquo;{template.message}&rdquo;
                </p>
              </div>
              <Button
                variant="secondary"
                className="min-h-11 self-start"
                leadingIcon={copiedIndex === idx ? RiCheckLine : RiFileCopyLine}
                onClick={() => handleCopy(idx, template.message)}
              >
                {copiedIndex === idx ? "Copied" : "Copy Message"}
              </Button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
