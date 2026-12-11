"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiLogoutBoxLine,
  RiMenuLine,
  RiNotification3Line,
  RiRefreshLine,
  RiSearchLine,
  RiUserLine,
} from "@remixicon/react";
import { Avatar } from "@/components/base/avatar/avatar";
import { Chip } from "@/components/base/badges/chip";
import { Counter } from "@/components/base/badges/counter";
import { Button, ButtonLink } from "@/components/base/buttons/button";
import {
  Dropdown,
  DropdownDivider,
  DropdownPopover,
  DropdownTrigger,
} from "@/components/base/dropdown/dropdown";
import { Kbd } from "@/components/base/kbd/kbd";
import { SkeletonText } from "@/components/base/skeleton/skeleton";
import { toast } from "@/components/base/toast/toast";
import { cx } from "@/utils/cx";
import { useDashboard } from "./DashboardContext";

interface FirstMoverAlertItem {
  alertId: string;
  fitScore: number;
  postedMinutesAgo: number;
  whyAlerted: string;
  job: {
    jobId: string;
    title: string;
    company: string;
    location: string;
  };
}

interface FirstMoverAlertsResponse {
  alerts: FirstMoverAlertItem[];
  emailConfigured: boolean;
}

async function fetchFirstMoverAlerts({
  signal,
}: {
  signal: AbortSignal;
}): Promise<FirstMoverAlertsResponse> {
  const res = await fetch("/api/alerts/first-mover", { signal, cache: "no-store" });
  if (!res.ok) {
    throw new Error("Unable to load first-mover alerts.");
  }
  const data = (await res.json()) as Partial<FirstMoverAlertsResponse>;
  return {
    alerts: Array.isArray(data.alerts) ? data.alerts : [],
    emailConfigured: Boolean(data.emailConfigured),
  };
}

export function TopBar() {
  const { user, openCommandPalette, toggleMobileMenu } = useDashboard();
  const router = useRouter();
  const [alertsDropdownOpen, setAlertsDropdownOpen] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const alertsQuery = useQuery({
    queryKey: ["first-mover-alerts"],
    queryFn: fetchFirstMoverAlerts,
    staleTime: 120_000,
  });

  const alertCount = alertsQuery.data?.alerts.length ?? 0;

  const handleDispatchAlerts = async () => {
    setSendingDigest(true);
    try {
      const res = await fetch("/api/alerts/first-mover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sendEmail: Boolean(alertsQuery.data?.emailConfigured),
          limit: 6,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        alerts?: FirstMoverAlertItem[];
        emailsSent?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(json?.error ?? "Alert sweep failed.");
      }
      await alertsQuery.refetch();
      const count = json?.alerts?.length ?? 0;
      const sent = json?.emailsSent ?? 0;
      toast.success("First-mover scan complete", {
        description:
          sent > 0
            ? `Found ${count} high-match role(s) and sent ${sent} email alert(s).`
            : `Found ${count} matching role(s) in your feed.`,
      });
    } catch (err) {
      toast.error("Alert scan failed", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setSendingDigest(false);
    }
  };

  const name = user.name?.trim() || user.email;
  const initials = (
    user.name
      ?.trim()
      .split(/\s+/)
      .map((part) => part[0])
      .slice(0, 2)
      .join("") || user.email.slice(0, 1)
  ).toUpperCase();

  const handleSignOut = async () => {
    setSigningOut(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST" });
      if (!response.ok) throw new Error();
      router.replace("/login");
      router.refresh();
    } catch {
      setError("Sign-out failed. Please retry.");
      setSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex min-h-16 w-full items-center justify-between gap-2 border-b border-separator-border bg-background-primary-default/85 px-3 py-2 backdrop-blur-md sm:gap-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Button
          variant="ghost"
          iconOnly
          leadingIcon={RiMenuLine}
          className="min-h-11 min-w-11 shrink-0 lg:hidden"
          onClick={toggleMobileMenu}
          aria-label="Open sidebar menu"
        />
        <Button
          variant="secondary"
          className="min-h-11 min-w-0 flex-1 justify-start sm:flex-initial sm:w-80"
          leadingIcon={RiSearchLine}
          onClick={openCommandPalette}
        >
          <span className="inline-flex min-w-0 items-center gap-2.5">
            <span className="truncate">Search opportunities</span>
            <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
          </span>
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <Dropdown isOpen={alertsDropdownOpen} onOpenChange={setAlertsDropdownOpen}>
          <DropdownTrigger
            className="relative flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2.5 text-text-secondary outline-none hover:bg-background-secondary-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            aria-label="First-mover job alerts"
          >
            <RiNotification3Line className="size-5 shrink-0" aria-hidden="true" />
            {alertCount > 0 && <Counter color="primary">{alertCount}</Counter>}
          </DropdownTrigger>
          <DropdownPopover
            aria-label="First-mover job alerts"
            placement="bottom end"
            offset={8}
            className="w-[min(24rem,calc(100vw-2rem))]"
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <div>
                <p className="text-body-medium text-text-primary">First-mover alerts</p>
                <p className="text-caption-1-regular text-text-secondary">
                  Recent roles aligned with your target titles
                </p>
              </div>
              <Button
                variant="ghost"
                size="small"
                className="min-h-11"
                disabled={sendingDigest}
                leadingIcon={RiRefreshLine}
                onClick={() => void handleDispatchAlerts()}
              >
                {sendingDigest ? "Scanning…" : "Scan"}
              </Button>
            </div>
            <DropdownDivider />
            <div className="max-h-72 space-y-2 overflow-y-auto p-2">
              {alertsQuery.isPending && (
                <div className="space-y-2 p-2">
                  <SkeletonText lines={2} lineClassName="h-3.5" />
                  <SkeletonText lines={2} lineClassName="h-3.5" />
                </div>
              )}
              {alertsQuery.isError && (
                <div className="space-y-2 p-2">
                  <p className="text-body-2-regular text-text-error-primary">
                    Could not load alerts.
                  </p>
                  <Button
                    variant="secondary"
                    size="small"
                    className="min-h-11"
                    onClick={() => void alertsQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              )}
              {!alertsQuery.isPending && !alertsQuery.isError && alertCount === 0 && (
                <div className="space-y-2 rounded-xl bg-background-secondary-default p-3">
                  <p className="text-body-2-regular text-text-secondary">
                    No new high-match roles in the last 72 hours.
                  </p>
                  <ButtonLink
                    href="/dashboard/jobs"
                    variant="secondary"
                    size="small"
                    className="min-h-11"
                    onClick={() => setAlertsDropdownOpen(false)}
                    trailingIcon={RiArrowRightLine}
                  >
                    Browse job feed
                  </ButtonLink>
                </div>
              )}
              {!alertsQuery.isPending &&
                !alertsQuery.isError &&
                alertsQuery.data?.alerts.map((alert) => (
                  <ButtonLink
                    key={alert.alertId}
                    href={`/dashboard/tailor/${encodeURIComponent(alert.job.jobId)}`}
                    variant="ghost"
                    className="flex min-h-11 w-full flex-col items-start gap-1 rounded-xl p-2.5 text-start hover:bg-background-secondary-hover"
                    onClick={() => setAlertsDropdownOpen(false)}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-body-2-medium text-text-primary">
                        {alert.job.title}
                      </span>
                      <Chip variant="caption" color="blue">
                        {alert.fitScore}%
                      </Chip>
                    </div>
                    <span className="truncate text-caption-1-regular text-text-secondary">
                      {alert.job.company} · {alert.job.location}
                    </span>
                  </ButtonLink>
                ))}
            </div>
          </DropdownPopover>
        </Dropdown>

        <Dropdown isOpen={profileDropdownOpen} onOpenChange={setProfileDropdownOpen}>
          <DropdownTrigger
            className="flex min-h-11 min-w-11 items-center gap-2 rounded-xl px-2 text-start outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            aria-label="User profile menu"
          >
            <Avatar size="md" color="blue" initials={initials} aria-hidden="true" />
            <span className="hidden max-w-40 truncate text-body-medium text-text-primary md:block">
              {name}
            </span>
            <RiArrowDownSLine
              aria-hidden="true"
              className={cx(
                "size-4 text-foreground-icon-secondary motion-safe:transition-transform",
                profileDropdownOpen && "rotate-180"
              )}
            />
          </DropdownTrigger>
          <DropdownPopover aria-label="User profile menu" placement="bottom end" offset={8}>
            <div className="max-w-72 px-3 py-2">
              <p className="truncate text-body-medium text-text-primary">{name}</p>
              <p dir="ltr" className="mt-1 truncate text-body-2-regular text-text-secondary">
                {user.email}
              </p>
            </div>
            <DropdownDivider />
            <ButtonLink
              href="/dashboard/resume"
              variant="ghost"
              leadingIcon={RiUserLine}
              className="min-h-11 w-full justify-start"
              onClick={() => setProfileDropdownOpen(false)}
            >
              Master profile
            </ButtonLink>
            <Button
              variant="ghost"
              leadingIcon={RiLogoutBoxLine}
              className="min-h-11 w-full justify-start"
              disabled={signingOut}
              onClick={handleSignOut}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
            {error && (
              <p role="alert" className="max-w-64 px-3 py-2 text-body-2-regular text-text-error-primary">
                {error}
              </p>
            )}
          </DropdownPopover>
        </Dropdown>
      </div>
    </header>
  );
}
