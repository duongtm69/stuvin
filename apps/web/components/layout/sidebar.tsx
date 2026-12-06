"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import {
  CaretLeft,
  CaretRight,
  CaretDown,
  ArrowUpRight,
  Bell,
  Wallet,
  GearSix,
  Clock,
  CaretRight as ChevronRight,
  House,
} from "@phosphor-icons/react";
import {
  NAV_ITEMS_V2,
  isRouteActive,
  type NavItemConfig,
} from "@/lib/config/navigation";
import { visibleNavigation } from "@/lib/config/navigation-visibility";
import { FlyoutMenu } from "./flyout-menu";

function formatStudioTimezone(ianaTimezone: string) {
  if (!ianaTimezone) return { ianaTimezone: "—", city: "—", gmtOffset: "GMT" };
  const cityRaw = ianaTimezone.split("/")[1] || ianaTimezone;
  const cityClean =
    cityRaw === "Ho_Chi_Minh" ? "Hồ Chí Minh" : cityRaw.replace(/_/g, " ");

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: ianaTimezone,
      timeZoneName: "shortOffset",
    });
    const parts = formatter.formatToParts(new Date());
    const gmtOffset =
      parts.find((p) => p.type === "timeZoneName")?.value || "GMT+7";
    return {
      ianaTimezone,
      city: cityClean,
      gmtOffset,
    };
  } catch {
    return {
      ianaTimezone,
      city: cityClean,
      gmtOffset: "GMT+7",
    };
  }
}

interface SidebarProps {
  permissions?: string[] | undefined;
  featureFlags?: Record<string, boolean> | undefined;
  entitlements?: Record<string, boolean> | string[] | undefined;
  planTier?: string | undefined;
  activeApps?: Record<string, boolean> | undefined;
  orgName?: string | undefined;
  timezone?: string | undefined;
  collapsed?: boolean | undefined;
  onToggleCollapse?: (() => void) | undefined;
  onboardingRemainingCount?: number | undefined;
  inboxUnreadCount?: number | undefined;
}

interface ActiveFlyoutState {
  item: NavItemConfig;
  top: number;
  trigger: HTMLElement;
  focusFirst: boolean;
  pinned: boolean;
}

function getFlyoutEstimatedHeight(item: NavItemConfig): number {
  const children = item.children || [];
  if (children.length === 0) return 60;
  const isLarge = children.length > 12;
  if (isLarge) return 380;

  const sectionCount = new Set(
    children.map((c) => c.sectionHeader).filter(Boolean),
  ).size;
  const baseHeader = 36;
  const sectionHeadersHeight = sectionCount * 22;
  const itemsHeight = children.length * 34;
  const padding = 20;
  return baseHeader + sectionHeadersHeight + itemsHeight + padding;
}

function safeTranslate(
  t: (key: string) => string,
  key: string,
  fallback?: string,
): string {
  try {
    const res = t(key);
    if (
      res &&
      res !== key &&
      !res.startsWith("navigation.") &&
      res !== `navigation.${key}`
    )
      return res;
    return fallback || key;
  } catch {
    return fallback || key;
  }
}

export function Sidebar({
  permissions = [],
  featureFlags = {},
  entitlements = {},
  planTier = "FREE",
  activeApps = {},
  orgName,
  timezone,
  collapsed = false,
  onToggleCollapse,
  onboardingRemainingCount,
  inboxUnreadCount,
}: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentUrl = searchParams?.toString()
    ? `${pathname}?${searchParams.toString()}`
    : pathname;
  const [showTzPopover, setShowTzPopover] = useState(false);
  const [orgDropdownOpen, setOrgDropdownOpen] = useState(false);
  const [activeFlyout, setActiveFlyout] = useState<ActiveFlyoutState | null>(
    null,
  );
  const orgRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const tNav = useTranslations("navigation");
  const en = useLocale() === "en";

  const tzInfo = timezone ? formatStudioTimezone(timezone) : null;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (orgRef.current && !orgRef.current.contains(e.target as Node)) {
        setOrgDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleItemMouseEnter = (
    item: NavItemConfig,
    el: HTMLElement,
    focusFirst = false,
    pinned = false,
  ) => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    const rect = el.getBoundingClientRect();
    const estimatedHeight = getFlyoutEstimatedHeight(item);
    const viewportHeight =
      typeof window !== "undefined" ? window.innerHeight : 800;

    // Align exactly with item's top, but smoothly clamp so it never overflows viewport bottom
    const maxTop = Math.max(12, viewportHeight - estimatedHeight - 16);
    const finalTop = Math.max(12, Math.min(rect.top, maxTop));

    setActiveFlyout({
      item,
      top: finalTop,
      trigger: el.matches("button,a")
        ? el
        : (el.querySelector<HTMLElement>("button,a") ?? el),
      focusFirst,
      pinned,
    });
  };

  const handleItemMouseLeave = () => {
    if (activeFlyout?.pinned) return;
    closeTimeoutRef.current = setTimeout(() => {
      setActiveFlyout(null);
    }, 120);
  };

  const handleFlyoutMouseEnter = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  };

  const handleFlyoutMouseLeave = () => {
    if (activeFlyout?.pinned) return;
    closeTimeoutRef.current = setTimeout(() => {
      setActiveFlyout(null);
    }, 120);
  };

  // Filter main menu items & pinned settings according to permissions, feature flags, entitlements, and active apps
  const permittedItems = visibleNavigation(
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
  const visibleNavItems = permittedItems
    .filter((item) => !item.isPinnedBottom)
    .map((item) => {
      if (item.id === "onboarding") {
        const count = onboardingRemainingCount ?? 0;
        return {
          ...item,
          badge:
            count > 0
              ? {
                  type: "count" as const,
                  value: count.toString(),
                  variant: "primary" as const,
                }
              : undefined,
        };
      }
      if (item.id === "inbox") {
        const count = inboxUnreadCount ?? 0;
        return {
          ...item,
          badge:
            count > 0
              ? {
                  type: "count" as const,
                  value: count.toString(),
                  variant: "primary" as const,
                }
              : undefined,
        };
      }
      return item;
    });

  const pinnedBottomItems = permittedItems.filter(
    (item) => item.isPinnedBottom,
  );

  const asideRef = useRef<HTMLElement>(null);
  const posDividerRef = useRef<HTMLDivElement>(null);

  const hasOnboarding = visibleNavItems.some(
    (item) => item.id === "onboarding",
  );
  const defaultCollapseTop = hasOnboarding ? 232 : 193;
  const [collapseButtonTop, setCollapseButtonTop] =
    useState<number>(defaultCollapseTop);

  const updateCollapseBtnPosition = () => {
    if (posDividerRef.current && asideRef.current) {
      const dividerRect = posDividerRef.current.getBoundingClientRect();
      const asideRect = asideRef.current.getBoundingClientRect();
      const top = dividerRect.top - asideRect.top + dividerRect.height / 2;
      if (top > 0) {
        setCollapseButtonTop(top);
      }
    }
  };

  useEffect(() => {
    updateCollapseBtnPosition();
    const timer = setTimeout(updateCollapseBtnPosition, 50);
    const timer2 = setTimeout(updateCollapseBtnPosition, 250);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateCollapseBtnPosition);
      if (asideRef.current) observer.observe(asideRef.current);
      if (posDividerRef.current) observer.observe(posDividerRef.current);
    }
    window.addEventListener("resize", updateCollapseBtnPosition);

    return () => {
      clearTimeout(timer);
      clearTimeout(timer2);
      if (observer) observer.disconnect();
      window.removeEventListener("resize", updateCollapseBtnPosition);
    };
  }, [collapsed, hasOnboarding]);

  useEffect(() => {
    setActiveFlyout(null);
    setOrgDropdownOpen(false);
  }, [currentUrl, collapsed]);
  useEffect(() => {
    if (!activeFlyout) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (activeFlyout.trigger.contains(target) ||
        Boolean(document.getElementById("sidebar-flyout")?.contains(target)));
    const dismiss = (event: Event) => {
      if (!inside(event.target)) setActiveFlyout(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setActiveFlyout(null);
        activeFlyout.trigger.focus();
      }
    };
    const resize = () => setActiveFlyout(null);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, [activeFlyout]);
  useEffect(
    () => () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    },
    [],
  );

  return (
    <aside
      ref={asideRef}
      aria-label={en ? "Studio navigation" : "Điều hướng studio"}
      suppressHydrationWarning
      data-collapsed={collapsed}
      style={{
        width: collapsed ? "64px" : "240px",
        height: "100%",
        maxHeight: "100vh",
        position: "sticky",
        top: 0,
        backgroundColor: "var(--bg-surface)",
        borderRight: "1px solid var(--border-default)",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        overflow: "visible",
        transition: "width 200ms cubic-bezier(0.4, 0, 0.2, 1)",
        zIndex: 60,
      }}
    >
      {/* ── Collapse / Expand Button (Sticky on Sidebar border line, vertically centered on Point of Sale / Classes divider) ── */}
      {onToggleCollapse && (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={
            collapsed
              ? en
                ? "Expand sidebar"
                : "Mở rộng thanh điều hướng"
              : en
                ? "Collapse sidebar"
                : "Thu gọn thanh điều hướng"
          }
          title={
            collapsed
              ? en
                ? "Expand sidebar"
                : "Mở rộng thanh điều hướng"
              : en
                ? "Collapse sidebar"
                : "Thu gọn thanh điều hướng"
          }
          style={{
            position: "absolute",
            top: `${collapseButtonTop}px`,
            right: "-12px",
            transform: "translateY(-50%)",
            width: "24px",
            height: "24px",
            borderRadius: "50%",
            backgroundColor: "var(--color-surface, #FFFFFF)",
            border: "1px solid var(--color-border, #CBD5E1)",
            boxShadow: "0 2px 6px rgba(0, 0, 0, 0.12)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            zIndex: 100,
            color: "var(--color-text-secondary, #64748B)",
            transition:
              "top 150ms ease, transform 150ms ease, background-color 150ms ease, border-color 150ms ease, color 150ms ease",
            padding: 0,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = "translateY(-50%) scale(1.15)";
            e.currentTarget.style.backgroundColor =
              "var(--color-primary-light, #EEF2FF)";
            e.currentTarget.style.color = "var(--color-primary, #4F46E5)";
            e.currentTarget.style.borderColor = "var(--color-primary, #4F46E5)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = "translateY(-50%) scale(1)";
            e.currentTarget.style.backgroundColor =
              "var(--color-surface, #FFFFFF)";
            e.currentTarget.style.color =
              "var(--color-text-secondary, #64748B)";
            e.currentTarget.style.borderColor = "var(--color-border, #CBD5E1)";
          }}
        >
          {collapsed ? (
            <CaretRight size={13} weight="bold" />
          ) : (
            <CaretLeft size={13} weight="bold" />
          )}
        </button>
      )}

      {/* ── Top Header: Studio Avatar & Name ── */}
      <div ref={orgRef} style={{ position: "relative" }}>
        <button
          onClick={() => setOrgDropdownOpen(!orgDropdownOpen)}
          style={{
            width: "100%",
            height: "60px",
            display: "flex",
            alignItems: "center",
            padding: collapsed ? "0 12px" : "0 16px",
            borderBottom: "1px solid var(--color-border, #E2E8F0)",
            backgroundColor: "transparent",
            borderTop: "none",
            borderLeft: "none",
            borderRight: "none",
            cursor: "pointer",
            textAlign: "left",
            gap: "10px",
            transition: "background-color 150ms ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor =
              "var(--color-surface-raised, #F8FAFC)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "transparent";
          }}
        >
          <div
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              backgroundColor: "var(--color-primary, #4F46E5)",
              color: "#FFFFFF",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 700,
              fontSize: "14px",
              fontFamily: "var(--font-manrope)",
              flexShrink: 0,
            }}
          >
            {orgName ? orgName.charAt(0).toUpperCase() : "S"}
          </div>

          {!collapsed && (
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span
                style={{
                  fontSize: "14px",
                  fontWeight: 700,
                  fontFamily: "var(--font-manrope)",
                  color: "var(--color-text-primary, #0F172A)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {orgName || "Studio"}
              </span>
              <CaretDown
                size={14}
                weight="bold"
                color="var(--color-text-muted, #94A3B8)"
              />
            </div>
          )}
        </button>

        {/* Studio Header Dropdown */}
        {orgDropdownOpen && (
          <div
            style={{
              position: "absolute",
              top: "calc(100% + 6px)",
              left: "12px",
              width: "200px",
              backgroundColor: "var(--color-surface, #FFFFFF)",
              border: "1px solid var(--color-border, #E2E8F0)",
              borderRadius: "12px",
              boxShadow: "0 12px 28px rgba(0, 0, 0, 0.12)",
              zIndex: 100,
              padding: "6px",
              fontFamily: "var(--font-inter)",
            }}
          >
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOrgDropdownOpen(false)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "9px 12px",
                borderRadius: "6px",
                color: "var(--color-text-primary, #0F172A)",
                fontSize: "13px",
                fontWeight: 500,
                textDecoration: "none",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor =
                  "var(--color-surface-raised, #F8FAFC)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <ArrowUpRight size={16} weight="bold" />
              <span>{en ? "Studio booking page" : "Trang đặt lịch Studio"}</span>
            </a>

            <a
              href={process.env.NEXT_PUBLIC_APP_URL || "http://localhost:4000"}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOrgDropdownOpen(false)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "9px 12px",
                borderRadius: "6px",
                color: "var(--color-text-primary, #0F172A)",
                fontSize: "13px",
                fontWeight: 500,
                textDecoration: "none",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor =
                  "var(--color-surface-raised, #F8FAFC)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <House size={16} weight="regular" />
              <span>{en ? "STUVIN Home" : "Trang chủ STUVIN"}</span>
            </a>

            <Link
              href="/notifications"
              onClick={() => setOrgDropdownOpen(false)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "9px 12px",
                borderRadius: "6px",
                color: "var(--color-text-primary, #0F172A)",
                fontSize: "13px",
                fontWeight: 500,
                textDecoration: "none",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor =
                  "var(--color-surface-raised, #F8FAFC)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <Bell size={16} weight="regular" />
              <span>
                {safeTranslate(
                  tNav,
                  "notifications",
                  en ? "Notifications" : "Thông báo",
                )}
              </span>
            </Link>

            <Link
              href="/billing"
              onClick={() => setOrgDropdownOpen(false)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "9px 12px",
                borderRadius: "6px",
                color: "var(--color-text-primary, #0F172A)",
                fontSize: "13px",
                fontWeight: 500,
                textDecoration: "none",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor =
                  "var(--color-surface-raised, #F8FAFC)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <Wallet size={16} weight="regular" />
              <span>
                {safeTranslate(
                  tNav,
                  "billing",
                  en ? "Billing" : "Hóa đơn & Thanh toán",
                )}
              </span>
            </Link>

            <Link
              href="/settings"
              onClick={() => setOrgDropdownOpen(false)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "9px 12px",
                borderRadius: "6px",
                color: "var(--color-primary, #4F46E5)",
                backgroundColor: "var(--color-primary-light, #EEF2FF)",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <GearSix size={16} weight="bold" />
              <span>
                {safeTranslate(tNav, "settings", en ? "Settings" : "Cài đặt")}
              </span>
            </Link>
          </div>
        )}
      </div>

      {/* ── Navigation V2 Primary List ── */}
      <nav
        aria-label={en ? "Main navigation" : "Menu chính"}
        onScroll={() => {
          updateCollapseBtnPosition();
          setActiveFlyout(null);
        }}
        style={{
          flex: 1,
          padding: "10px 8px",
          overflowY: "auto",
          scrollbarWidth: "thin",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
          {visibleNavItems.map((item) => {
            const isActive = isRouteActive(currentUrl, item);
            const IconComponent = item.icon;
            const label = safeTranslate(tNav, item.labelKey, item.label);
            const hasChildren = Boolean(
              item.children && item.children.length > 0,
            );
            const isFlyoutOpen = activeFlyout?.item.id === item.id;

            return (
              <div
                key={item.id}
                style={{ display: "flex", flexDirection: "column" }}
              >
                <div
                  style={{ position: "relative" }}
                  onMouseEnter={(e) => {
                    if (hasChildren || collapsed) {
                      handleItemMouseEnter(item, e.currentTarget);
                    }
                  }}
                  onMouseLeave={handleItemMouseLeave}
                >
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        if (
                          activeFlyout?.item.id === item.id &&
                          activeFlyout.pinned
                        ) {
                          setActiveFlyout(null);
                        } else {
                          handleItemMouseEnter(
                            item,
                            e.currentTarget,
                            e.detail === 0,
                            true,
                          );
                        }
                      }}
                      title={collapsed ? label : undefined}
                      aria-label={label}
                      aria-controls={
                        isFlyoutOpen ? "sidebar-flyout" : undefined
                      }
                      aria-expanded={isFlyoutOpen}
                      onKeyDown={(event) => {
                        if (
                          event.key === "ArrowRight" ||
                          event.key === "ArrowDown"
                        ) {
                          event.preventDefault();
                          handleItemMouseEnter(
                            item,
                            event.currentTarget,
                            true,
                            true,
                          );
                        }
                      }}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: collapsed ? "center" : "space-between",
                        padding: collapsed ? "8px 0" : "8px 10px",
                        borderRadius: "6px",
                        color: isActive
                          ? "var(--color-primary, #4F46E5)"
                          : "var(--color-text-primary, #0F172A)",
                        backgroundColor: isActive
                          ? "var(--color-primary-light, #EEF2FF)"
                          : isFlyoutOpen
                            ? "var(--color-surface-raised, #F8FAFC)"
                            : "transparent",
                        fontSize: "13.5px",
                        fontFamily: "var(--font-inter)",
                        fontWeight: isActive ? 600 : 500,
                        textDecoration: "none",
                        border: "none",
                        cursor: "pointer",
                        textAlign: "left",
                        transition:
                          "background-color 150ms ease, color 150ms ease",
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive)
                          e.currentTarget.style.backgroundColor =
                            "var(--color-surface-raised, #F8FAFC)";
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive && !isFlyoutOpen)
                          e.currentTarget.style.backgroundColor = "transparent";
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                        }}
                      >
                        {IconComponent && typeof IconComponent !== "string" ? (
                          <IconComponent
                            size={18}
                            weight={isActive ? "bold" : "regular"}
                            style={{ flexShrink: 0 }}
                          />
                        ) : null}
                        {!collapsed && (
                          <span
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {label}
                          </span>
                        )}
                      </div>

                      {!collapsed && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          {item.badge && (
                            <span
                              style={{
                                fontSize: "11px",
                                fontWeight: 700,
                                minWidth: "20px",
                                height: "20px",
                                borderRadius: "999px",
                                padding: "0 6px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor:
                                  item.badge.variant === "danger"
                                    ? "#EF4444"
                                    : "var(--brand-primary, #4F46E5)",
                                color: "#FFFFFF",
                              }}
                            >
                              {item.badge.value}
                            </span>
                          )}
                          <ChevronRight
                            size={12}
                            weight="bold"
                            style={{ opacity: 0.6 }}
                          />
                        </div>
                      )}
                    </button>
                  ) : (
                    <Link
                      href={item.route}
                      title={collapsed ? label : undefined}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: collapsed ? "center" : "space-between",
                        padding: collapsed ? "8px 0" : "8px 10px",
                        borderRadius: "6px",
                        color: isActive
                          ? "var(--color-primary, #4F46E5)"
                          : "var(--color-text-primary, #0F172A)",
                        backgroundColor: isActive
                          ? "var(--color-primary-light, #EEF2FF)"
                          : isFlyoutOpen
                            ? "var(--color-surface-raised, #F8FAFC)"
                            : "transparent",
                        fontSize: "13.5px",
                        fontFamily: "var(--font-inter)",
                        fontWeight: isActive ? 600 : 500,
                        textDecoration: "none",
                        transition:
                          "background-color 150ms ease, color 150ms ease",
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive)
                          e.currentTarget.style.backgroundColor =
                            "var(--color-surface-raised, #F8FAFC)";
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive && !isFlyoutOpen)
                          e.currentTarget.style.backgroundColor = "transparent";
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                        }}
                      >
                        {IconComponent && typeof IconComponent !== "string" ? (
                          <IconComponent
                            size={18}
                            weight={isActive ? "bold" : "regular"}
                            style={{ flexShrink: 0 }}
                          />
                        ) : null}
                        {!collapsed && (
                          <span
                            style={{
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {label}
                          </span>
                        )}
                      </div>

                      {!collapsed && item.badge && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              minWidth: "20px",
                              height: "20px",
                              borderRadius: "999px",
                              padding: "0 6px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              backgroundColor:
                                item.badge.variant === "danger"
                                  ? "#EF4444"
                                  : "var(--brand-primary, #4F46E5)",
                              color: "#FFFFFF",
                            }}
                          >
                            {item.badge.value}
                          </span>
                        </div>
                      )}
                    </Link>
                  )}
                </div>

                {/* Section Group Divider */}
                {item.hasDividerAfter && (
                  <div
                    ref={item.id === "pos" ? posDividerRef : undefined}
                    style={{
                      height: "1px",
                      backgroundColor: "var(--color-border, #E2E8F0)",
                      margin: "6px 4px",
                      opacity: 0.8,
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </nav>

      {/* ── Pinned Items at Sidebar Bottom (Refer & Earn, Settings) ── */}
      {pinnedBottomItems.length > 0 && (
        <div
          style={{
            padding: collapsed ? "8px 4px" : "8px",
            borderTop: "1px solid var(--color-border, #E2E8F0)",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
            position: "relative",
          }}
        >
          {pinnedBottomItems.map((pinnedItem) => {
            const isActive = isRouteActive(currentUrl, pinnedItem);
            const IconComponent = pinnedItem.icon;
            const label = safeTranslate(
              tNav,
              pinnedItem.labelKey,
              pinnedItem.label,
            );

            return (
              <div key={pinnedItem.id} style={{ position: "relative" }}>
                <Link
                  href={pinnedItem.route}
                  title={collapsed ? label : undefined}
                  onMouseEnter={(e) => {
                    if (!isActive)
                      e.currentTarget.style.backgroundColor =
                        "var(--color-surface-raised, #F8FAFC)";
                    if (pinnedItem.children?.length || collapsed) {
                      handleItemMouseEnter(pinnedItem, e.currentTarget);
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive && activeFlyout?.item.id !== pinnedItem.id)
                      e.currentTarget.style.backgroundColor = "transparent";
                    handleItemMouseLeave();
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: collapsed ? "center" : "flex-start",
                    gap: "10px",
                    padding: collapsed ? "8px 0" : "8px 10px",
                    borderRadius: "6px",
                    color: isActive
                      ? "var(--color-primary, #4F46E5)"
                      : "var(--color-text-secondary, #475569)",
                    backgroundColor: isActive
                      ? "var(--color-primary-light, #EEF2FF)"
                      : activeFlyout?.item.id === pinnedItem.id
                        ? "var(--color-surface-raised, #F8FAFC)"
                        : "transparent",
                    fontSize: "13px",
                    fontFamily: "var(--font-inter)",
                    fontWeight: isActive ? 600 : 500,
                    textDecoration: "none",
                    transition: "background-color 150ms ease, color 150ms ease",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    {IconComponent && typeof IconComponent !== "string" ? (
                      <IconComponent
                        size={17}
                        weight={isActive ? "bold" : "regular"}
                      />
                    ) : null}
                    {!collapsed && <span>{label}</span>}
                  </div>
                </Link>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Studio Timezone Widget (Footer) ── */}
      {!collapsed && tzInfo && (
        <div
          style={{
            padding: "8px 12px 10px",
            borderTop: "1px solid var(--color-border, #E2E8F0)",
            position: "relative",
          }}
        >
          <button
            onClick={() => setShowTzPopover(!showTzPopover)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "11px",
              color: "var(--color-text-muted, #94A3B8)",
              backgroundColor: "transparent",
              border: "none",
              cursor: "pointer",
              padding: 0,
              fontFamily: "var(--font-inter)",
            }}
          >
            <Clock size={13} weight="regular" />
            <span
              style={{
                fontWeight: 600,
                color: "var(--color-text-secondary, #475569)",
              }}
            >
              {tzInfo.city}
            </span>
            <span>({tzInfo.gmtOffset})</span>
          </button>
        </div>
      )}

      {/* ── Fixed Floating Flyout Menu (Aligned precisely with sidebar divider line) ── */}
      {activeFlyout && (activeFlyout.item.children?.length || collapsed) && (
        <FloatingFlyoutContainer
          activeFlyout={activeFlyout}
          collapsed={collapsed}
          tNav={tNav}
          onMouseEnter={handleFlyoutMouseEnter}
          onMouseLeave={handleFlyoutMouseLeave}
          onClose={() => setActiveFlyout(null)}
        />
      )}
    </aside>
  );
}

function FloatingFlyoutContainer({
  activeFlyout,
  collapsed,
  tNav,
  onMouseEnter,
  onMouseLeave,
  onClose,
}: {
  activeFlyout: ActiveFlyoutState;
  collapsed: boolean;
  tNav: (key: string) => string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [adjustedTop, setAdjustedTop] = useState<number>(activeFlyout.top);

  // Automatically measure rendered height and push upwards if it exceeds screen bottom
  useEffect(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const flyoutHeight = rect.height;

    // Calculate maximum allowed top position so the entire menu stays fully visible
    const maxTop = Math.max(8, viewportHeight - flyoutHeight - 12);
    const finalTop = Math.max(8, Math.min(activeFlyout.top, maxTop));
    setAdjustedTop(finalTop);
  }, [activeFlyout]);

  useEffect(() => {
    if (activeFlyout.focusFirst)
      containerRef.current
        ?.querySelector<HTMLAnchorElement>("a[href]")
        ?.focus();
  }, [activeFlyout]);
  const filteredChildren = activeFlyout.item.children?.length
    ? activeFlyout.item.children
    : [activeFlyout.item];

  return (
    <div
      ref={containerRef}
      id="sidebar-flyout"
      role="region"
      aria-label={safeTranslate(
        tNav,
        activeFlyout.item.labelKey,
        activeFlyout.item.label,
      )}
      style={{
        position: "fixed",
        left: collapsed ? "64px" : "240px",
        top: `${adjustedTop}px`,
        zIndex: 99999,
        paddingLeft: 0,
        margin: 0,
        maxWidth: `calc(100vw - ${collapsed ? 64 : 240}px - 12px)`,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <FlyoutMenu
        parentItem={activeFlyout.item}
        childrenItems={filteredChildren}
        tNav={tNav}
        onClose={onClose}
      />
    </div>
  );
}
