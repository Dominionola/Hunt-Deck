import React from "react";
import { redirect } from "next/navigation";
import { ResumeHubClient } from "@/features/tailor/components/ResumeHubClient";
import { getAuthenticatedUser } from "@/services/auth/serverAuth";
import { loadResumeHubData } from "@/services/tailor/loadResumeHub";

export const metadata = {
  title: "Resume Hub — Master & Tailored Resumes | Hunt Deck",
  description:
    "Audit and refine your Master Resume baseline, manage tailored resumes by job, and launch new tailoring packs.",
};

export default async function TailorPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");

  const hub = await loadResumeHubData(user.id);

  return (
    <ResumeHubClient
      initialMasterResume={hub.masterResume}
      tailoredApplications={hub.tailoredApplications}
      suggestedJobs={hub.suggestedJobs}
    />
  );
}
