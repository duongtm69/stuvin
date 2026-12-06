"use client";

import { useState, useEffect } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileTopBar } from "@/components/layout/mobile-nav";
import { usePathname } from "next/navigation";
import { StuvinQueryProvider } from "@/lib/query-client";
import { useTranslations, useLocale } from "next-intl";
import { StudioPermissionsProvider } from "@/components/studio-permissions";
import { GlobalSearchDialog } from "@/components/ui/global-search-dialog";

interface AppShellClientProps {
  children: React.ReactNode;
  organizationId: string;
  viewerUserId: string;
  orgName?: string | undefined;
  orgSlug?: string | undefined;
  timezone?: string | undefined;
  permissions?: string[];
  featureFlags?: Record<string, boolean>;
  activeApps?: Record<string, boolean>;
  userOrgs?: Array<{ slug: string; name: string }>;
  planTier?: string | undefined;
  onboardingRemainingCount?: number;
  inboxUnreadCount?: number;
}

export function AppShellClient({
  children,
  organizationId,
  viewerUserId,
  orgName,
  orgSlug,
  timezone,
  permissions = [],
  featureFlags = {},
  activeApps = {},
  userOrgs = [],
  planTier = "FREE",
  onboardingRemainingCount,
  inboxUnreadCount,
}: AppShellClientProps) {
  const pathname = usePathname();
  const locale = useLocale();
  const tNav = useTranslations("navigation");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [liveInboxUnreadCount, setLiveInboxUnreadCount] = useState<
    number | undefined
  >(inboxUnreadCount);

  useEffect(() => {
    setLiveInboxUnreadCount(inboxUnreadCount);
  }, [inboxUnreadCount]);

  useEffect(() => {
    const handleUnreadUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ unreadCount?: number }>;
      if (typeof customEvent.detail?.unreadCount === "number") {
        setLiveInboxUnreadCount(customEvent.detail.unreadCount);
      }
    };
    window.addEventListener("stuvin:inbox-unread-update", handleUnreadUpdate);
    return () =>
      window.removeEventListener(
        "stuvin:inbox-unread-update",
        handleUnreadUpdate,
      );
  }, []);

  useEffect(() => {
    const tablet = window.matchMedia("(max-width: 1023px)");
    const changed = () => setSidebarCollapsed(tablet.matches);
    changed();
    tablet.addEventListener("change", changed);
    return () => tablet.removeEventListener("change", changed);
  }, []);

  const getBreadcrumb = (path: string): string => {
    if (path.startsWith("/onboarding")) return tNav("onboarding");
    if (path.startsWith("/dashboard")) return tNav("dashboard");
    if (path.startsWith("/inbox")) return tNav("inbox");
    if (path.startsWith("/pos")) return tNav("pos");
    if (path.startsWith("/classes")) return tNav("classes");
    if (path.startsWith("/tuition-ledgers")) return tNav("tuitionLedgers");
    if (path.startsWith("/schedule")) return tNav("schedule");
    if (path.startsWith("/attendance")) return tNav("attendance");
    if (path.startsWith("/appointments")) return tNav("appointments");
    if (path.startsWith("/customers")) return tNav("customers");
    if (path.startsWith("/memberships")) return tNav("memberships");
    if (path.startsWith("/team")) return tNav("team");
    if (path.startsWith("/teachers")) return tNav("teachers");
    if (path.startsWith("/marketing")) return tNav("marketing");
    if (path.startsWith("/community")) return tNav("community");
    if (path.startsWith("/analytics")) return tNav("analytics");
    if (path.startsWith("/financials")) return tNav("financials");
    if (path.startsWith("/finance")) return tNav("finance");
    if (path.startsWith("/payroll")) return tNav("payroll");
    if (path.startsWith("/apps")) return tNav("apps");
    if (path.startsWith("/notifications")) return tNav("notifications");
    if (path.startsWith("/settings")) return tNav("settings");
    return "";
  };

  const breadcrumb = getBreadcrumb(pathname);

  return (
    <StudioPermissionsProvider permissions={permissions} organizationId={organizationId} viewerUserId={viewerUserId}>
      <StuvinQueryProvider orgSlug={orgSlug}>
        <div
          suppressHydrationWarning
          className="flex min-h-screen md:h-screen md:overflow-hidden flex-col bg-[var(--bg-app)] text-[var(--text-primary)] font-inter antialiased"
        >
          {/* Mobile View Header (< 768px) with full slide-over drawer */}
          <div className="sticky top-0 z-40 block md:hidden shrink-0">
            <MobileTopBar
              orgName={orgName}
              orgSlug={orgSlug}
              permissions={permissions}
              featureFlags={featureFlags}
              activeApps={activeApps}
              planTier={planTier}
              onboardingRemainingCount={onboardingRemainingCount}
              inboxUnreadCount={liveInboxUnreadCount}
            />
          </div>

          <div
            suppressHydrationWarning
            className="flex flex-1 min-w-0 md:h-full md:overflow-hidden relative"
          >
            {/* Desktop (>= 1024px) & Tablet (768–1023px) Sidebar */}
            <div className="hidden md:flex shrink-0 h-full sticky top-0 self-start z-50 overflow-visible">
              <Sidebar
                permissions={permissions}
                featureFlags={featureFlags}
                activeApps={activeApps}
                planTier={planTier}
                orgName={orgName}
                timezone={timezone}
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
                onboardingRemainingCount={onboardingRemainingCount}
                inboxUnreadCount={liveInboxUnreadCount}
              />
            </div>

            {/* Main Content Workspace */}
            <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative z-1">
              <div className="hidden md:block shrink-0">
                <Topbar
                  breadcrumb={breadcrumb}
                  orgName={orgName}
                  orgSlug={orgSlug}
                  permissions={permissions}
                  featureFlags={featureFlags}
                  activeApps={activeApps}
                  userOrgs={userOrgs}
                />
              </div>

              <main className="flex-1 p-4 md:p-6 overflow-y-auto bg-[var(--bg-app)] flex flex-col min-h-0">
                <div className="flex-1 pb-6 w-full max-w-[var(--content-max-width)] mx-auto">
                  {children}
                </div>

                {/* Footer: Centered Powered By STUVIN */}
                <footer className="pt-6 pb-4 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] font-inter mt-auto shrink-0">
                  <span>{locale === "vi" ? "Vận hành bởi" : "Powered by"}</span>
                  <div className="flex items-center gap-1.5">
                    <div className="w-5 h-5 flex items-center justify-center">
                      <img
                        src="/logo-icon.png"
                        alt="STUVIN Logo"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <span className="font-manrope font-extrabold text-[var(--text-primary)] tracking-wide text-xs">
                      STUVIN
                    </span>
                  </div>
                </footer>
              </main>
            </div>
          </div>

          {/* Global Command Palette Search Modal */}
          <GlobalSearchDialog />
        </div>
      </StuvinQueryProvider>
    </StudioPermissionsProvider>
  );
}
