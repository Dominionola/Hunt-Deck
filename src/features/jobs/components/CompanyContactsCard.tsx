"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  LinkedinLogo,
  Copy,
  CheckCircle,
  PaperPlaneTilt,
  Sparkle,
  WarningCircle,
  ArrowsClockwise,
  MagnifyingGlass,
  ArrowSquareOut,
  Plus,
} from "@phosphor-icons/react";
import { toast } from "@/components/base/toast/toast";
import {
  formatEmailWithPattern,
  resolveCompanyDomain,
  type EnrichedContact,
  type PeopleSearchShortcut,
} from "@/services/contacts/contactIntelligenceService";
import { OutreachModal } from "@/features/contacts/components/OutreachModal";

interface CompanyContactsCardProps {
  companyName: string;
  roleTitle: string;
  jobDescription?: string;
}

interface EnrichApiPayload {
  contacts?: EnrichedContact[];
  searchShortcuts?: PeopleSearchShortcut[];
  companyLinkedInUrl?: string;
  resolvedCompanyName?: string;
  candidateContext?: {
    fullName?: string;
    topSkills?: string[];
    experienceYears?: number;
    verifiedHighlight?: string;
  };
}

export function CompanyContactsCard({
  companyName,
  roleTitle,
  jobDescription,
}: CompanyContactsCardProps) {
  const [activeContactForOutreach, setActiveContactForOutreach] = useState<EnrichedContact | null>(null);
  const [copiedEmailMap, setCopiedEmailMap] = useState<Record<string, boolean>>({});
  const [manualName, setManualName] = useState("");
  const [manualTitle, setManualTitle] = useState("");

  const jdFingerprint = jobDescription ? `${jobDescription.length}:${jobDescription.slice(0, 80)}` : "";

  const {
    data: enrichData,
    isPending: isLoading,
    isError,
    error: queryError,
    refetch,
  } = useQuery({
    queryKey: ["contacts", "enrich-v2", companyName.trim().toLowerCase(), roleTitle.trim().toLowerCase(), jdFingerprint],
    queryFn: async ({ signal }): Promise<EnrichApiPayload> => {
      const res = await fetch("/api/contacts/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName, roleTitle, jobDescription }),
        signal,
      });
      if (!res.ok) {
        throw new Error("Failed to discover contacts");
      }
      return (await res.json()) as EnrichApiPayload;
    },
    staleTime: 15 * 60_000,
  });

  const contacts = enrichData?.contacts ?? [];
  const searchShortcuts = enrichData?.searchShortcuts ?? [];
  const companyLinkedInUrl = enrichData?.companyLinkedInUrl ?? "";
  const resolvedCompanyName = enrichData?.resolvedCompanyName || companyName;
  const candidateContext = enrichData?.candidateContext;

  const handleOpenManualOutreach = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = manualName.trim();
    if (!cleanName) return;
    const cleanTitle = manualTitle.trim() || "Engineering Lead";
    const domain = resolveCompanyDomain(resolvedCompanyName);
    const predictedEmail = domain ? formatEmailWithPattern(cleanName, domain, "{first}.{last}") : "";

    // Persist the manual find into the shared directory (best-effort).
    void fetch("/api/contacts/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: resolvedCompanyName, fullName: cleanName, title: cleanTitle }),
    }).catch(() => {});

    setActiveContactForOutreach({
      id: `manual-${Date.now()}`,
      fullName: cleanName,
      title: cleanTitle,
      companyName: resolvedCompanyName,
      linkedinUrl: "",
      roleType: /recruiter|talent/i.test(cleanTitle)
        ? "recruiter"
        : /manager|director|head/i.test(cleanTitle)
        ? "hiring_manager"
        : "team_lead",
      department: "Engineering",
      summarySnippet: `Added manually for ${resolvedCompanyName}`,
      email: predictedEmail || "Not provided",
      emailPatternUsed: "{first}.{last}",
      confidenceTier: "unverified",
      confidenceScore: 60,
      source: "pattern_inferred",
      isDismissed: false,
    });
  };

  const error = isError
    ? queryError instanceof Error
      ? queryError.message
      : "Failed to discover contacts"
    : null;

  const handleCopyEmail = (contact: EnrichedContact) => {
    navigator.clipboard.writeText(contact.email);
    setCopiedEmailMap((prev) => ({ ...prev, [contact.id]: true }));
    toast.success("Email copied", {
      description: `Copied ${contact.email} (${contact.confidenceTier})`,
    });
    setTimeout(() => {
      setCopiedEmailMap((prev) => ({ ...prev, [contact.id]: false }));
    }, 2000);
  };

  // 1. Loading Skeleton State (pulsing #FAF7F0)
  if (isLoading) {
    return (
      <div className="p-4 bg-white border border-[#E5E1D8] rounded-xl space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#E5E1D8]">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded-md bg-[#FAF7F0] animate-pulse" />
            <div className="h-4 w-40 bg-[#FAF7F0] rounded-md animate-pulse" />
          </div>
          <div className="h-4 w-20 bg-[#FAF7F0] rounded-full animate-pulse" />
        </div>
        <div className="space-y-2">
          {[1, 2].map((i) => (
            <div key={i} className="p-3 bg-[#FAF7F0]/60 rounded-lg space-y-2 animate-pulse">
              <div className="h-4 w-32 bg-[#E5E1D8] rounded" />
              <div className="h-3 w-48 bg-[#E5E1D8] rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 2. Error State
  if (error) {
    return (
      <div className="p-4 bg-white border border-red-200 rounded-xl space-y-2 text-xs">
        <div className="flex items-center gap-2 text-red-700 font-bold">
          <WarningCircle size={16} />
          <span>Contact Intelligence Unavailable</span>
        </div>
        <p className="text-[#5B6478]">{error}</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF7F0] hover:bg-[#FAF7F0]/80 text-[#16213A] border border-[#E5E1D8] rounded-lg font-semibold cursor-pointer"
        >
          <ArrowsClockwise size={12} />
          <span>Retry Discovery</span>
        </button>
      </div>
    );
  }

  const renderSearchShortcutsAndManual = () => (
    <div className="space-y-3 pt-2 border-t border-[#E5E1D8]">
      {searchShortcuts.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#16213A] flex items-center gap-1.5">
              <MagnifyingGlass size={13} className="text-[#2D5F8A]" />
              <span>Find Employees at {resolvedCompanyName}</span>
            </span>
            {companyLinkedInUrl && (
              <a
                href={`${companyLinkedInUrl}/people/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D5F8A] hover:underline"
              >
                <LinkedinLogo size={13} />
                <span>Company People</span>
                <ArrowSquareOut size={11} />
              </a>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            {searchShortcuts.map((sc) => (
              <div
                key={sc.id}
                className="p-2.5 bg-[#FAF7F0] border border-[#E5E1D8] rounded-lg flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="text-[11px] font-bold text-[#16213A]">{sc.label}</div>
                  <div className="text-[10px] text-[#5B6478] leading-snug mt-0.5">
                    {sc.description}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <a
                    href={sc.linkedInSearchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-white bg-[#2D5F8A] hover:bg-[#2D5F8A]/90 rounded"
                  >
                    <LinkedinLogo size={11} />
                    <span>LinkedIn</span>
                  </a>
                  <a
                    href={sc.googleXrayUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#16213A] bg-white hover:bg-[#FAF7F0] border border-[#E5E1D8] rounded"
                  >
                    <span>X-Ray</span>
                    <ArrowSquareOut size={10} />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={handleOpenManualOutreach}
        className="p-3 bg-[#FAF7F0]/60 border border-[#E5E1D8] rounded-lg space-y-2"
      >
        <div className="text-[11px] font-bold text-[#16213A] flex items-center gap-1.5">
          <Plus size={12} className="text-[#2D5F8A]" />
          <span>Found someone on LinkedIn? Draft grounded outreach</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <input
            type="text"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder="Contact name (e.g. Jane Doe)"
            className="px-2.5 py-1.5 text-[11px] bg-white border border-[#E5E1D8] rounded-md text-[#16213A] focus:outline-none focus:ring-2 focus:ring-[#2D5F8A]"
          />
          <input
            type="text"
            value={manualTitle}
            onChange={(e) => setManualTitle(e.target.value)}
            placeholder="Role (e.g. Engineering Manager)"
            className="px-2.5 py-1.5 text-[11px] bg-white border border-[#E5E1D8] rounded-md text-[#16213A] focus:outline-none focus:ring-2 focus:ring-[#2D5F8A]"
          />
          <button
            type="submit"
            disabled={!manualName.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#16213A] hover:bg-[#0D1527] disabled:opacity-50 rounded-md cursor-pointer"
          >
            <PaperPlaneTilt size={12} />
            <span>Draft Message</span>
          </button>
        </div>
      </form>
    </div>
  );

  // 3. Empty contacts fallback — still actionable with LinkedIn search + manual outreach
  if (contacts.length === 0) {
    return (
      <>
        <div className="p-4 bg-white border border-[#E5E1D8] rounded-xl space-y-3 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 shrink-0 rounded-full bg-[#FAF7F0] border border-[#E5E1D8] flex items-center justify-center text-[#2D5F8A]">
              <Users size={16} />
            </div>
            <div>
              <div className="text-xs font-bold text-[#16213A]">
                Find &amp; Message Employees at {resolvedCompanyName}
              </div>
              <p className="text-[11px] text-[#5B6478] mt-0.5">
                No direct email was printed in the posting. Use the 1-click people searches below to find a hiring manager or team lead, then generate a grounded outreach note.
              </p>
            </div>
          </div>

          {renderSearchShortcutsAndManual()}
        </div>

        {activeContactForOutreach && (
          <OutreachModal
            contact={activeContactForOutreach}
            roleTitle={roleTitle}
            candidateName={candidateContext?.fullName}
            candidateSkills={candidateContext?.topSkills}
            experienceYears={candidateContext?.experienceYears}
            verifiedHighlight={candidateContext?.verifiedHighlight}
            onClose={() => setActiveContactForOutreach(null)}
          />
        )}
      </>
    );
  }

  // 4. Interactive State
  return (
    <>
      <div className="p-4 bg-white border border-[#E5E1D8] rounded-xl space-y-3 shadow-2xs">
        <div className="flex items-center justify-between pb-2 border-b border-[#E5E1D8]">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-[#2D5F8A]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#16213A]">
              Key Contacts & Hiring Leads
            </h4>
          </div>

          <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap shrink-0">
            <Sparkle size={11} weight="fill" />
            <span>
              {contacts.length} {contacts.length === 1 ? "Decision Maker" : "Decision Makers"} Found
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {contacts.map((contact) => {
            const isHiringMgr = contact.roleType === "hiring_manager";
            const isExec = contact.roleType === "executive";
            const isCopied = copiedEmailMap[contact.id];

            return (
              <div
                key={contact.id}
                className="p-3 bg-[#FAF7F0]/50 border border-[#E5E1D8] rounded-lg space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-xs text-[#16213A]">{contact.fullName}</span>

                      {/* Role Pill */}
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${isHiringMgr
                          ? "bg-emerald-100 text-emerald-800"
                          : isExec
                            ? "bg-purple-100 text-purple-800"
                            : "bg-blue-100 text-blue-800"
                          }`}
                      >
                        {isHiringMgr
                          ? "Likely Hiring Manager"
                          : isExec
                            ? "Executive Sponsor"
                            : "Team Lead / Peer"}
                      </span>
                      {contact.saved && (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#FAF7F0] text-[#16213A] border border-[#E5E1D8]">
                          Saved contact
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-[#5B6478] mt-0.5 leading-snug">
                      {contact.title} • {contact.department}
                    </p>
                  </div>

                  {/* LinkedIn Link (only when profile URL is safe HTTPS) */}
                  {contact.linkedinUrl && /^https:\/\//i.test(contact.linkedinUrl) && (
                    <a
                      href={contact.linkedinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 p-1 rounded-md text-[#5B6478] hover:text-[#0077b5] hover:bg-white transition-colors"
                      title={`View ${contact.fullName} on LinkedIn`}
                    >
                      <LinkedinLogo size={16} />
                    </a>
                  )}
                </div>

                {/* Email Address & Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-[#E5E1D8]/60 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#5B6478] font-mono text-[11px] truncate max-w-[200px]">
                      {contact.email}
                    </span>

                    {/* Verified Confidence Badge */}
                    <span
                      title={
                        contact.confidenceTier === "verified"
                          ? "Confirmed corporate email syntax pattern"
                          : contact.confidenceTier === "high_confidence"
                            ? "High-confidence pattern match for this company domain"
                            : "Estimated from standard corporate email syntax (not SMTP-verified)"
                      }
                      className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full uppercase tracking-wider ${contact.confidenceTier === "verified"
                        ? "bg-emerald-100 text-emerald-800"
                        : contact.confidenceTier === "high_confidence"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-neutral-100 text-neutral-700"
                        }`}
                    >
                      {contact.confidenceTier === "verified"
                        ? "Verified Pattern"
                        : contact.confidenceTier === "high_confidence"
                          ? "High Confidence"
                          : "Pattern Inferred"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyEmail(contact)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#16213A] bg-white hover:bg-[#FAF7F0] border border-[#E5E1D8] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {isCopied ? (
                        <>
                          <CheckCircle size={12} className="text-emerald-600" weight="fill" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>Copy Email</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveContactForOutreach(contact)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#2D5F8A] hover:bg-[#2D5F8A]/90 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <PaperPlaneTilt size={12} />
                      <span>Draft Outreach</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {renderSearchShortcutsAndManual()}
      </div>

      {/* 1-Click Outreach Modal */}
      {activeContactForOutreach && (
        <OutreachModal
          contact={activeContactForOutreach}
          roleTitle={roleTitle}
          candidateName={candidateContext?.fullName}
          candidateSkills={candidateContext?.topSkills}
          experienceYears={candidateContext?.experienceYears}
          verifiedHighlight={candidateContext?.verifiedHighlight}
          onClose={() => setActiveContactForOutreach(null)}
        />
      )}
    </>
  );
}
