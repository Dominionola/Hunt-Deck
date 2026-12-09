"use client";

import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  RiCalendarCheckLine,
  RiCheckLine,
  RiExternalLinkLine,
  RiFileCopyLine,
  RiLinkedinBoxLine,
  RiMailLine,
} from "@remixicon/react";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Input } from "@/components/base/input/input";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@/components/base/modal/modal";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/base/segmented-control/segmented-control";
import { toast } from "@/components/base/toast/toast";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { resumeParsedDataSchema, type ResumeParsedData } from "@/lib/validations/resume";
import {
  generateFollowUp1ValueAdd,
  generateFollowUp2Graceful,
  generatePostInterviewThankYou,
  type GeneratedFollowUpDraft,
} from "@/services/ai/followUpGenerator";
import {
  generateApplicationFollowUpSchedule,
  type FollowUpScheduleItem,
  type FollowUpType,
} from "@/services/followup/followUpScheduler";
import { cx } from "@/utils/cx";
import { buildFollowUpContext } from "../followUpContext";
import type { PipelineApplication } from "../types";

interface FollowUpActionsDrawerProps {
  application: PipelineApplication;
  isOpen: boolean;
  onClose: () => void;
  onFollowUpLogged?: (applicationId: string, logNote: string) => void;
}

async function fetchPrimaryResumeForFollowUp({
  signal,
}: {
  signal: AbortSignal;
}): Promise<ResumeParsedData | null> {
  const res = await fetch("/api/resumes", { signal, cache: "no-store" });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { resume?: { parsedData?: unknown } | null } | null;
  if (!data?.resume?.parsedData) return null;
  const parsed = resumeParsedDataSchema.safeParse(data.resume.parsedData);
  return parsed.success ? parsed.data : null;
}

function scheduleStatusColor(status: FollowUpScheduleItem["status"]): ChipColor {
  if (status === "DUE_TODAY") return "yellow";
  if (status === "OVERDUE") return "rose";
  if (status === "SENT") return "lime";
  return "soft";
}

export function FollowUpActionsDrawer({
  application,
  isOpen,
  onClose,
  onFollowUpLogged,
}: FollowUpActionsDrawerProps) {
  const { user } = useDashboard();
  const [selectedType, setSelectedType] = useState<FollowUpType>("FOLLOW_UP_1");
  const [activeChannelTab, setActiveChannelTab] = useState<"email" | "inmail">("email");
  const [customHook, setCustomHook] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const { data: parsedResume } = useQuery({
    queryKey: ["primary-resume-followup"],
    queryFn: fetchPrimaryResumeForFollowUp,
    enabled: isOpen,
    staleTime: 5 * 60_000,
  });

  const schedule: FollowUpScheduleItem[] = useMemo(() => {
    return generateApplicationFollowUpSchedule({
      id: application.id,
      company: application.company,
      role: application.role,
      appliedDate: application.appliedDate || new Date().toISOString().split("T")[0],
      interviewDate: application.interviewDate,
      contact: application.contact,
    });
  }, [application]);

  const activeDraft: GeneratedFollowUpDraft = useMemo(() => {
    const context = buildFollowUpContext({
      application,
      user,
      parsedResume,
      customHook,
    });

    if (selectedType === "FOLLOW_UP_2") {
      return generateFollowUp2Graceful(context);
    }
    if (selectedType === "POST_INTERVIEW_THANK_YOU") {
      return generatePostInterviewThankYou(context);
    }
    return generateFollowUp1ValueAdd(context);
  }, [application, user, parsedResume, customHook, selectedType]);

  const handleCopy = (key: string, text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    toast.success("Copied to clipboard", {
      description: `${label} ready to paste.`,
    });
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const handleLogFollowUpSent = () => {
    const label =
      selectedType === "FOLLOW_UP_1"
        ? "Follow-Up #1 (Value-Add Check-In)"
        : selectedType === "FOLLOW_UP_2"
        ? "Follow-Up #2 (Graceful Final Touch)"
        : "Post-Interview Thank-You Note";

    const note = `Sent ${label} via ${activeChannelTab} on ${new Date().toLocaleDateString()}.`;
    if (onFollowUpLogged) {
      onFollowUpLogged(application.id, note);
    }
    toast.success("Follow-Up Logged", {
      description: `Recorded follow-up action in ${application.company} application timeline.`,
    });
  };

  return (
    <Modal size="xl" isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
      <ModalHeader
        title={`Follow-Up Cadence · ${application.company}`}
        description={`${application.role} · Applied: ${application.appliedDate || "Recently"}`}
      />

      <ModalBody>
        <div className="space-y-5 pt-1">
          <div className="space-y-2">
            <p className="text-caption-1-semibold text-text-secondary">
              Follow-up milestone schedule
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {schedule.map((item) => {
                const isSelected = selectedType === item.type;
                const typeLabel =
                  item.type === "FOLLOW_UP_1"
                    ? "Follow-Up #1"
                    : item.type === "FOLLOW_UP_2"
                    ? "Follow-Up #2"
                    : "Thank-You Note";

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedType(item.type)}
                    className={cx(
                      "min-h-11 rounded-2xl border p-3 text-start outline-none motion-safe:transition-colors focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                      isSelected
                        ? "border-accent-700 bg-background-secondary-default ring-1 ring-accent-700"
                        : "border-border-button-default bg-background-primary-default hover:border-border-button-hover"
                    )}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-body-2-medium text-text-primary">{typeLabel}</span>
                      <Chip variant="caption" color={scheduleStatusColor(item.status)}>
                        {item.status.replace(/_/g, " ")}
                      </Chip>
                    </div>
                    <p className="text-caption-1-regular text-text-secondary">
                      Due: <span className="font-mono tabular-nums text-text-primary">{item.scheduledDate}</span>
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedType === "FOLLOW_UP_1" && (
            <Input
              label="Optional value-add hook"
              placeholder={`e.g. recent ${application.company} launch or matching project`}
              value={customHook}
              onChange={setCustomHook}
              hint="Defaults to your verified resume skills and role priorities if left blank."
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              aria-label="Follow-up channel"
              selectedKeys={[activeChannelTab]}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0];
                if (next === "email" || next === "inmail") {
                  setActiveChannelTab(next);
                }
              }}
            >
              <SegmentedControlItem id="email">
                <span className="inline-flex min-h-9 items-center gap-1.5">
                  <RiMailLine className="size-4" aria-hidden="true" />
                  <span>Email Draft</span>
                </span>
              </SegmentedControlItem>
              <SegmentedControlItem id="inmail">
                <span className="inline-flex min-h-9 items-center gap-1.5">
                  <RiLinkedinBoxLine className="size-4" aria-hidden="true" />
                  <span>InMail (≤300 chars)</span>
                </span>
              </SegmentedControlItem>
            </SegmentedControl>

            <span className="font-mono text-caption-1-regular tabular-nums text-text-secondary">
              {activeChannelTab === "email"
                ? `${activeDraft.wordCount} words`
                : `${activeDraft.inMailCharacterCount}/300 chars`}
            </span>
          </div>

          <div className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4 sm:p-5">
            {activeChannelTab === "email" && (
              <div className="border-b border-separator-border pb-2.5 text-body-2-regular">
                <span className="text-text-secondary">Subject: </span>
                <span className="text-body-2-medium text-text-primary">{activeDraft.subject}</span>
              </div>
            )}

            <div className="whitespace-pre-wrap text-body-2-regular leading-relaxed text-text-primary">
              {activeChannelTab === "email" ? activeDraft.emailBody : activeDraft.inMailDraft}
            </div>
          </div>
        </div>
      </ModalBody>

      <ModalFooter>
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {activeChannelTab === "email" ? (
              <>
                <ButtonLink
                  href={activeDraft.mailtoUrl}
                  className="min-h-11"
                  leadingIcon={RiExternalLinkLine}
                >
                  Launch Mail Client
                </ButtonLink>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  leadingIcon={copiedKey === "email_body" ? RiCheckLine : RiFileCopyLine}
                  onClick={() => handleCopy("email_body", activeDraft.emailBody, "Email Draft")}
                >
                  {copiedKey === "email_body" ? "Copied" : "Copy Body"}
                </Button>
              </>
            ) : (
              <Button
                className="min-h-11"
                leadingIcon={copiedKey === "inmail_text" ? RiCheckLine : RiFileCopyLine}
                onClick={() => handleCopy("inmail_text", activeDraft.inMailDraft, "LinkedIn InMail")}
              >
                {copiedKey === "inmail_text" ? "Copied InMail" : "Copy 300-Char InMail"}
              </Button>
            )}
          </div>

          <Button
            variant="secondary"
            className="min-h-11"
            leadingIcon={RiCalendarCheckLine}
            onClick={handleLogFollowUpSent}
          >
            Mark Sent &amp; Log Note
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
