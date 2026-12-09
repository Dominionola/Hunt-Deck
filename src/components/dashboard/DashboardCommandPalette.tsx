"use client";

import React from "react";
import { useRouter } from "next/navigation";
import {
  RiBriefcaseLine,
  RiFileAddLine,
  RiFileTextLine,
  RiHome5Line,
  RiKanbanView,
  RiRefreshLine,
  RiSearchLine,
  RiSettings3Line,
  RiSparklingLine,
  RiUserLine,
} from "@remixicon/react";
import {
  CommandPalette,
  CommandPaletteItem,
  CommandPaletteSection,
} from "@/components/base/command-palette/command-palette";
import { toast } from "@/components/base/toast/toast";
import { useDashboard } from "./DashboardContext";

const STATUS_LABELS: Record<string, string> = {
  SAVED: "Saved",
  APPLIED: "Applied",
  INTERVIEWING: "Interviewing",
  OFFER: "Offer",
  REJECTED: "Rejected",
};

export function DashboardCommandPalette() {
  const router = useRouter();
  const { user, metrics, refreshMetrics, commandPaletteOpen, setCommandPaletteOpen } = useDashboard();

  const recentApps = metrics.status === "ready" ? metrics.data.recentApplications : [];
  const primaryResumeTitle =
    metrics.status === "ready" && metrics.data.primaryResume
      ? metrics.data.primaryResume.title
      : "Upload or review your resume";

  const handleAction = (key: string | number) => {
    const actionKey = String(key);
    setCommandPaletteOpen(false);

    if (actionKey.startsWith("app-")) {
      router.push("/dashboard/applications");
      return;
    }

    switch (actionKey) {
      case "nav-home":
        router.push("/dashboard");
        break;
      case "nav-jobs":
      case "search-jobs":
        router.push("/dashboard/jobs");
        break;
      case "nav-applications":
        router.push("/dashboard/applications");
        break;
      case "nav-tailor":
      case "open-tailor":
        router.push("/dashboard/tailor");
        break;
      case "nav-linkedin":
        router.push("/dashboard/linkedin");
        break;
      case "nav-profile":
      case "upload-resume":
        router.push("/dashboard/resume");
        break;
      case "nav-admin-sources":
        router.push("/dashboard/admin/sources");
        break;
      case "refresh-metrics":
        refreshMetrics();
        toast.success("Workspace metrics refreshed");
        break;
      default:
        break;
    }
  };

  return (
    <CommandPalette
      isOpen={commandPaletteOpen}
      onOpenChange={setCommandPaletteOpen}
      onAction={handleAction}
      shortcut="k"
      placeholder="Jump to workspace, application, or action…"
    >
      <CommandPaletteSection title="Quick Actions">
        <CommandPaletteItem
          id="search-jobs"
          icon={RiSearchLine}
          description="Browse matched ATS & live catalog roles"
        >
          Search Job Matches
        </CommandPaletteItem>
        <CommandPaletteItem
          id="open-tailor"
          icon={RiFileTextLine}
          description="Tailor resume & cover letter for a role"
        >
          Open Resume Writer
        </CommandPaletteItem>
        <CommandPaletteItem
          id="upload-resume"
          icon={RiFileAddLine}
          description={primaryResumeTitle}
        >
          Update Master Resume
        </CommandPaletteItem>
        <CommandPaletteItem
          id="refresh-metrics"
          icon={RiRefreshLine}
          description="Reload pipeline counts and activity"
        >
          Refresh Workspace Metrics
        </CommandPaletteItem>
      </CommandPaletteSection>

      {recentApps.length > 0 && (
        <CommandPaletteSection title="Recent Applications">
          {recentApps.map((app) => {
            const statusLabel = STATUS_LABELS[app.status] ?? app.status;
            return (
              <CommandPaletteItem
                key={app.id}
                id={`app-${app.id}`}
                icon={RiBriefcaseLine}
                description={`${app.company} · ${statusLabel}`}
              >
                {app.title}
              </CommandPaletteItem>
            );
          })}
        </CommandPaletteSection>
      )}

      <CommandPaletteSection title="Workspace Navigation">
        <CommandPaletteItem
          id="nav-home"
          icon={RiHome5Line}
          description="Pipeline summary and recent activity"
        >
          Mission Control
        </CommandPaletteItem>
        <CommandPaletteItem
          id="nav-jobs"
          icon={RiSearchLine}
          description="Vector-matched feed & global catalog search"
        >
          Job Discovery
        </CommandPaletteItem>
        <CommandPaletteItem
          id="nav-applications"
          icon={RiKanbanView}
          description="Kanban pipeline CRM & follow-ups"
        >
          Pipeline CRM
        </CommandPaletteItem>
        <CommandPaletteItem
          id="nav-tailor"
          icon={RiFileTextLine}
          description="Resume Hub, ATS writer & PDF/DOCX export"
        >
          Resume Writer
        </CommandPaletteItem>
        <CommandPaletteItem
          id="nav-linkedin"
          icon={RiSparklingLine}
          description="Profile audit, headline & About optimizer"
        >
          LinkedIn Optimizer
        </CommandPaletteItem>
        <CommandPaletteItem
          id="nav-profile"
          icon={RiUserLine}
          description="Verified skills & extracted resume profile"
        >
          Master Profile
        </CommandPaletteItem>
        {user.role === "ADMIN" && (
          <CommandPaletteItem
            id="nav-admin-sources"
            icon={RiSettings3Line}
            description="Manage reviewed employer ATS boards"
          >
            Job Sources
          </CommandPaletteItem>
        )}
      </CommandPaletteSection>
    </CommandPalette>
  );
}
