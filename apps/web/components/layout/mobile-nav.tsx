"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { useTheme } from "@/components/theme-provider";
import {
  List,
  X,
  Globe,
  Sun,
  Moon,
  Desktop,
  Bell,
  CaretDown,
  CaretRight,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { NAV_ITEMS_V2, isRouteActive } from "@/lib/config/navigation";
import { visibleNavigation } from "@/lib/config/navigation-visibility";
import { switchLocale } from "@/lib/locale-client";
import styles from "./mobile-nav.module.css";

interface MobileNavProps {
  orgName?: string | undefined;
  orgSlug?: string | undefined;
  permissions?: string[] | undefined;
  featureFlags?: Record<string, boolean> | undefined;
  entitlements?: Record<string, boolean> | string[] | undefined;
  planTier?: string | undefined;
  activeApps?: Record<string, boolean> | undefined;
  onboardingRemainingCount?: number | undefined;
  inboxUnreadCount?: number | undefined;
}

export function MobileTopBar({
  orgName,
  permissions = [],
  featureFlags = {},
  entitlements,
  planTier = "FREE",
  activeApps = {},
  onboardingRemainingCount,
  inboxUnreadCount,
}: MobileNavProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentUrl = searchParams?.toString()
    ? `${pathname}?${searchParams.toString()}`
    : pathname;
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [expandedAccordionId, setExpandedAccordionId] = useState<string | null>(
    null,
  );
  const drawerRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const en = locale === "en";

  useEffect(() => {
    setMounted(true);
  }, []);

  // Close drawer on route change
  useEffect(() => {
    setIsDrawerOpen(false);
  }, [currentUrl]);

  // Body scroll lock when drawer is open
  useEffect(() => {
    if (!isDrawerOpen || !mounted) return;
    const dialog = drawerRef.current;
    if (!dialog) return;
    const opener = openerRef.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    closeRef.current?.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
      if (opener?.getClientRects().length) opener.focus();
    };
  }, [isDrawerOpen, mounted]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const changed = () => {
      if (desktop.matches) setIsDrawerOpen(false);
    };
    changed();
    desktop.addEventListener("change", changed);
    return () => desktop.removeEventListener("change", changed);
  }, []);

  const toggleLanguage = () => {
    const nextLocale = locale === "vi" ? "en" : "vi";
    switchLocale(nextLocale);
  };

  const cycleTheme = () => {
    if (theme === "light") setTheme("dark");
    else if (theme === "dark") setTheme("system");
    else setTheme("light");
  };

  const tNav = useTranslations("navigation");

  const visibleItems = visibleNavigation(
    NAV_ITEMS_V2,
    {
      permissions,
      featureFlags,
      entitlements,
      planTier,
      isOwnerOrAdmin:
        permissions.includes("*") || permissions.includes("org.admin"),
    },
    activeApps,
    onboardingRemainingCount,
  );

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 w-full max-w-full items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-surface)]/95 px-2.5 sm:px-4 backdrop-blur-md overflow-hidden">
        {/* Left: Hamburger Button & Studio Brand */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            ref={openerRef}
            disabled={!mounted}
            onClick={() => setIsDrawerOpen(true)}
            aria-label={en ? "Open Navigation Drawer" : "Mở menu điều hướng"}
            aria-expanded={isDrawerOpen}
            aria-controls="mobile-navigation-drawer"
            aria-haspopup="dialog"
            className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
          >
            <List size={22} weight="bold" />
          </button>

          <Link href="/dashboard" className="flex items-center gap-1.5 min-w-0">
            <div className="flex h-6 w-6 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)] p-1 text-white shadow-xs">
              <img
                src="/logo-icon.png"
                alt="STUVIN"
                className="h-full w-full object-contain"
              />
            </div>
            <span className="font-manrope text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate max-w-[80px] sm:max-w-[140px]">
              {orgName || "STUVIN"}
            </span>
          </Link>
        </div>

        {/* Right: Quick Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Global Search trigger */}
          <button
            type="button"
            disabled={!mounted}
            onClick={() => {
              window.dispatchEvent(
                new KeyboardEvent("keydown", { key: "k", metaKey: true }),
              );
            }}
            aria-label={en ? "Search" : "Tìm kiếm"}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
          >
            <MagnifyingGlass size={17} weight="bold" />
          </button>

          {/* Theme switcher */}
          <button
            type="button"
            disabled={!mounted}
            onClick={cycleTheme}
            aria-label={en ? "Toggle Theme" : "Đổi giao diện"}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer"
          >
            {!mounted ? (
              <Desktop size={16} weight="bold" />
            ) : theme === "dark" ? (
              <Moon size={16} weight="bold" />
            ) : theme === "light" ? (
              <Sun size={16} weight="bold" />
            ) : (
              <Desktop size={16} weight="bold" />
            )}
          </button>

          {/* Language toggle */}
          <button
            type="button"
            disabled={!mounted}
            onClick={toggleLanguage}
            aria-label={en ? "Language Switcher" : "Đổi ngôn ngữ"}
            className="flex h-8 items-center gap-1 px-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[10px] sm:text-[11px] font-bold text-[var(--text-primary)] cursor-pointer"
          >
            <Globe size={12} weight="bold" />
            <span>{locale.toUpperCase()}</span>
          </button>

          {/* Notifications */}
          <Link
            href="/notifications"
            aria-label={en ? "Notifications" : "Thông báo"}
            className="relative flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
          >
            <Bell size={17} weight="bold" />
            {inboxUnreadCount !== undefined && inboxUnreadCount > 0 && (
              <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[var(--brand-primary)]" />
            )}
          </Link>
        </div>
      </header>

      {/* Slide-over Mobile Navigation Drawer */}
      {isDrawerOpen &&
        mounted &&
        createPortal(
          <dialog
            ref={drawerRef}
            id="mobile-navigation-drawer"
            aria-label={en ? "Studio navigation" : "Điều hướng studio"}
            aria-modal="true"
            className={styles.drawer}
            onCancel={() => setIsDrawerOpen(false)}
            onKeyDown={(event) => {
              if (event.key !== "Tab") return;
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])',
                ),
              ).filter((element) => element.getClientRects().length > 0);
              const first = items[0],
                last = items.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                const box = event.currentTarget.getBoundingClientRect();
                if (
                  event.clientX < box.left ||
                  event.clientX > box.right ||
                  event.clientY < box.top ||
                  event.clientY > box.bottom
                )
                  setIsDrawerOpen(false);
              }
            }}
          >
            {/* Drawer Header */}
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-default)] px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand-primary)] p-1 text-white">
                  <img
                    src="/logo-icon.png"
                    alt="STUVIN"
                    className="h-full w-full object-contain"
                  />
                </div>
                <span className="font-manrope text-sm font-bold text-[var(--text-primary)] truncate max-w-[180px]">
                  {orgName || "STUVIN Studio"}
                </span>
              </div>

              <button
                type="button"
                ref={closeRef}
                onClick={() => setIsDrawerOpen(false)}
                aria-label={
                  en ? "Close navigation drawer" : "Đóng menu điều hướng"
                }
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {/* Navigation Scrollable Items */}
            <nav
              aria-label={en ? "Main navigation" : "Menu chính"}
              className="flex-1 overflow-y-auto p-3 space-y-1 font-inter"
            >
              {visibleItems.map((item) => {
                const isActive = isRouteActive(currentUrl, item);
                const IconComponent = item.icon;
                const hasChildren = Boolean(
                  item.children && item.children.length > 0,
                );
                const isExpanded = expandedAccordionId === item.id;

                return (
                  <div key={item.id} className="rounded-xl overflow-hidden">
                    <div
                      className={`flex items-center justify-between min-h-[44px] px-3 rounded-xl transition-colors ${
                        isActive
                          ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold"
                          : "text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      }`}
                    >
                      <Link
                        href={item.route}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => {
                          if (currentUrl === item.route) setIsDrawerOpen(false);
                        }}
                        className="flex flex-1 items-center gap-3 py-2.5 text-sm"
                      >
                        {IconComponent && typeof IconComponent !== "string" ? (
                          <IconComponent
                            size={19}
                            weight={isActive ? "bold" : "regular"}
                            className="shrink-0"
                          />
                        ) : null}
                        <span className="truncate">{tNav(item.labelKey)}</span>

                        {item.id === "inbox" &&
                          Boolean(inboxUnreadCount) &&
                          inboxUnreadCount! > 0 && (
                            <span className="ml-auto rounded-full bg-[var(--brand-primary)] px-2 py-0.5 text-[11px] font-bold text-white">
                              {inboxUnreadCount}
                            </span>
                          )}

                        {item.id === "onboarding" &&
                          Boolean(onboardingRemainingCount) &&
                          onboardingRemainingCount! > 0 && (
                            <span className="ml-auto rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                              {onboardingRemainingCount}
                            </span>
                          )}
                      </Link>

                      {hasChildren && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedAccordionId(isExpanded ? null : item.id)
                          }
                          aria-label={`${isExpanded ? (en ? "Close" : "Đóng") : en ? "Open" : "Mở"} ${en ? "section" : "mục"} ${tNav(item.labelKey)}`}
                          aria-expanded={isExpanded}
                          aria-controls={`mobile-navigation-${item.id}`}
                          className="flex h-10 w-10 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {isExpanded ? (
                            <CaretDown size={15} weight="bold" />
                          ) : (
                            <CaretRight size={15} weight="bold" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Submenu Accordion */}
                    {hasChildren && isExpanded && (
                      <div
                        id={`mobile-navigation-${item.id}`}
                        className="ml-4 pl-3 border-l border-[var(--border-default)] my-1 space-y-0.5"
                      >
                        {item.children?.map((child) => {
                          const isChildActive = isRouteActive(
                            currentUrl,
                            child,
                          );
                          const ChildIcon = child.icon;

                          return (
                            <Link
                              key={child.id}
                              href={child.route}
                              aria-current={isChildActive ? "page" : undefined}
                              onClick={() => {
                                if (currentUrl === child.route)
                                  setIsDrawerOpen(false);
                              }}
                              className={`flex min-h-[44px] items-center gap-2.5 px-3 py-2 rounded-lg text-xs transition-colors ${
                                isChildActive
                                  ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold"
                                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                              }`}
                            >
                              {ChildIcon && typeof ChildIcon !== "string" ? (
                                <ChildIcon
                                  size={15}
                                  weight={isChildActive ? "bold" : "regular"}
                                  className="shrink-0"
                                />
                              ) : null}
                              <span className="truncate">
                                {tNav(child.labelKey)}
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            {/* Drawer Footer */}
            <div className="shrink-0 border-t border-[var(--border-default)] p-3 bg-[var(--bg-surface-muted)] text-xs text-[var(--text-muted)]">
              <span>STUVIN Studio</span>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
