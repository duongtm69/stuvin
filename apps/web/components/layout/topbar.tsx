"use client";

import { matchesScopedPermission } from "@stuvin/auth/permission-match";

import { useState, useRef, useEffect } from "react";
import {
  Bell,
  CaretDown,
  Check,
  Sun,
  Moon,
  Desktop,
  MagnifyingGlass,
  ChatTeardropText,
  Storefront,
  CalendarBlank,
  User,
  Clock,
  Question,
  SignOut,
  CaretRight,
  X,
  CircleNotch,
  Users,
  ChalkboardTeacher,
  Calendar,
  Funnel,
  Receipt,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/theme-provider";
import { useLocale } from "next-intl";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@stuvin/api-client";
import {
  QuickAddDialog,
  type QuickAddType,
} from "@/components/ui/quick-add-dialog";
import { ClockInDialog } from "@/components/ui/clock-in-dialog";
import { FeedbackModal } from "@/components/feedback/feedback-modal";
import { NotificationsPopover } from "@/components/layout/notifications-popover";
import { authClient } from "@/lib/auth-client";
import { switchLocale } from "@/lib/locale-client";

export interface SearchResultItem {
  id: string;
  type: "customer" | "teacher" | "class" | "lead" | "invoice";
  title: string;
  subtitle?: string;
  url: string;
}

const TYPE_ICONS: Record<SearchResultItem["type"], React.ReactNode> = {
  customer: <Users size={16} color="#6366F1" />,
  teacher: <ChalkboardTeacher size={16} color="#10B981" />,
  class: <Calendar size={16} color="#F59E0B" />,
  lead: <Funnel size={16} color="#8B5CF6" />,
  invoice: <Receipt size={16} color="#EC4899" />,
};

const TYPE_LABELS: Record<
  SearchResultItem["type"],
  { vi: string; en: string }
> = {
  customer: { vi: "Khách hàng", en: "Customer" },
  teacher: { vi: "Giáo viên", en: "Teacher" },
  class: { vi: "Lớp học", en: "Class" },
  lead: { vi: "Khách tiềm năng", en: "Lead" },
  invoice: { vi: "Hoá đơn", en: "Invoice" },
};

interface TopbarProps {
  breadcrumb?: string | undefined;
  orgName?: string | undefined;
  orgSlug?: string | undefined;
  notificationCount?: number;
  userOrgs?: Array<{ slug: string; name: string }>;
  permissions?: string[];
  featureFlags?: Record<string, boolean>;
  activeApps?: Record<string, boolean>;
}

function formatDisplayName(name?: string | null): string {
  if (!name) return "User";
  const parts = name.trim().split(/\s+/);
  const first = parts[0] || "User";
  if (parts.length === 1) return first;
  const last = parts[parts.length - 1];
  const lastInitial = last && last[0] ? last[0].toUpperCase() + "." : "";
  return `${first} ${lastInitial}`.trim();
}

export function Topbar({
  notificationCount = 0,
  permissions = [],
  featureFlags: _featureFlags = {},
  activeApps = {},
}: TopbarProps) {
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [langSubmenuOpen, setLangSubmenuOpen] = useState(false);
  const [quickAddType, setQuickAddType] = useState<QuickAddType>(null);
  const [clockInOpen, setClockInOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const userRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const { data: sessionData } = authClient.useSession();
  const user = sessionData?.user;

  // Real-time Profile Data
  const { data: profileData } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const res = await fetch("/api/me/profile");
      if (!res.ok) return null;
      return res.json();
    },
    staleTime: 5000,
  });

  const currentUserName = profileData?.data?.name || user?.name;
  const userDisplayName = formatDisplayName(currentUserName);

  // Live Unread Notifications
  const { data: notificationsData } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => apiClient.notifications.list(),
    refetchInterval: 30000,
  });
  const liveUnreadCount =
    notificationsData?.data?.filter((n) => !n.readAt).length ??
    notificationCount;

  // Expanding Search States
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchSelectedIndex, setSearchSelectedIndex] = useState(0);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const [mounted, setMounted] = useState(false);

  const isPosActive = pathname?.startsWith("/pos");
  const isScheduleActive = pathname?.startsWith("/schedule");

  useEffect(() => {
    setMounted(true);
  }, []);

  // Global shortcut listeners: 's' / 'S' or 'Cmd+K' / 'Ctrl+K'
  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (
        !isInput &&
        (e.key === "s" || e.key === "S") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        setSearchFocused(true);
        setTimeout(() => searchInputRef.current?.focus(), 20);
      }

      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchFocused(true);
        setTimeout(() => searchInputRef.current?.focus(), 20);
      }

      if (e.key === "Escape" && searchFocused) {
        setSearchFocused(false);
        setSearchQuery("");
        searchInputRef.current?.blur();
      }
    }

    const handleOpenEvent = () => {
      setSearchFocused(true);
      setTimeout(() => searchInputRef.current?.focus(), 20);
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("open-global-search", handleOpenEvent);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("open-global-search", handleOpenEvent);
    };
  }, [searchFocused]);

  // Click outside to collapse search and dropdowns
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
      if (userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false);
        setLangSubmenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced search query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(searchQuery)}&limit=10`,
        );
        if (res.ok) {
          const json = await res.json();
          setSearchResults(json.data || []);
          setSearchSelectedIndex(0);
        }
      } catch (err) {
        console.error("Search error:", err);
      } finally {
        setSearchLoading(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelectResult = (item: SearchResultItem) => {
    setSearchFocused(false);
    setSearchQuery("");
    router.push(item.url);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSearchSelectedIndex((prev) =>
        prev < searchResults.length - 1 ? prev + 1 : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSearchSelectedIndex((prev) =>
        prev > 0 ? prev - 1 : searchResults.length - 1,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searchResults.length > 0 && searchResults[searchSelectedIndex]) {
        handleSelectResult(searchResults[searchSelectedIndex]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setSearchFocused(false);
      setSearchQuery("");
      searchInputRef.current?.blur();
    }
  };

  const { theme, toggleTheme } = useTheme();

  const setLocaleCookie = (newLocale: "vi" | "en") => {
    setLangSubmenuOpen(false);
    setUserDropdownOpen(false);
    switchLocale(newLocale);
  };

  const handleSignOut = async () => {
    setUserDropdownOpen(false);
    await authClient.signOut();
    window.location.href = "/login";
  };

  return (
    <>
      <QuickAddDialog
        type={quickAddType}
        onClose={() => setQuickAddType(null)}
      />
      <ClockInDialog open={clockInOpen} onClose={() => setClockInOpen(false)} />
      <header
        suppressHydrationWarning
        style={{
          height: "60px",
          backgroundColor: "var(--bg-surface)",
          borderBottom: "1px solid var(--border-default)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 20px",
          gap: "16px",
          position: "sticky",
          top: 0,
          zIndex: 30,
          flexShrink: 0,
        }}
      >
        {/* ── Left Controls: Expanding Search Input (STUVIN Parity) ─────── */}
        <div
          ref={searchContainerRef}
          style={{
            position: "relative",
            flex: searchFocused ? 1 : "0 0 auto",
            maxWidth: searchFocused ? "600px" : "240px",
            width: searchFocused ? "100%" : "240px",
            transition: "all 220ms cubic-bezier(0.4, 0, 0.2, 1)",
            zIndex: 40,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              backgroundColor: searchFocused
                ? "var(--color-surface, #FFFFFF)"
                : "var(--color-surface-raised, #F1F5F9)",
              border: searchFocused
                ? "1px solid var(--color-primary, #6366F1)"
                : "1px solid var(--color-border, #E2E8F0)",
              borderRadius: "10px",
              padding: "0 10px",
              height: "36px",
              boxShadow: searchFocused
                ? "0 4px 14px rgba(0, 0, 0, 0.08)"
                : "none",
              transition:
                "background-color 200ms ease, border-color 200ms ease, box-shadow 200ms ease",
              cursor: "text",
            }}
            onClick={() => {
              setSearchFocused(true);
              searchInputRef.current?.focus();
            }}
          >
            <MagnifyingGlass
              size={16}
              weight={searchFocused ? "bold" : "regular"}
              color={
                searchFocused ? "var(--color-primary, #6366F1)" : "#94A3B8"
              }
              style={{ flexShrink: 0, transition: "color 150ms ease" }}
            />
            <input
              ref={searchInputRef}
              suppressHydrationWarning
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onKeyDown={handleSearchKeyDown}
              placeholder={locale === "vi" ? "Tìm kiếm..." : "Search"}
              style={{
                border: "none",
                background: "transparent",
                outline: "none",
                width: "100%",
                fontSize: "13.5px",
                fontFamily: "var(--font-inter)",
                color: "var(--color-text-primary)",
                fontWeight: 400,
              }}
            />

            {/* Right icons: Clear / Loading / S Badge / ESC */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                flexShrink: 0,
              }}
            >
              {searchLoading && (
                <CircleNotch
                  size={15}
                  weight="bold"
                  color="var(--color-primary, #6366F1)"
                  style={{ animation: "spin 1s linear infinite" }}
                />
              )}

              {searchQuery && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSearchQuery("");
                    setSearchResults([]);
                    searchInputRef.current?.focus();
                  }}
                  style={{
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    color: "#94A3B8",
                    display: "flex",
                    alignItems: "center",
                    padding: "2px",
                    borderRadius: "50%",
                  }}
                  aria-label={locale === "vi" ? "Xóa tìm kiếm" : "Clear search"}
                >
                  <X size={13} weight="bold" />
                </button>
              )}

              {!searchFocused ? (
                /* STUVIN Stacked Keycap Badge S */
                <kbd
                  suppressHydrationWarning
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "20px",
                    height: "20px",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "#94A3B8",
                    backgroundColor: "var(--color-surface, #FFFFFF)",
                    borderTop: "1px solid #CBD5E1",
                    borderLeft: "1px solid #CBD5E1",
                    borderRight: "1px solid #CBD5E1",
                    borderBottom: "2px solid #94A3B8",
                    borderRadius: "5px",
                    lineHeight: 1,
                    fontFamily: "var(--font-inter), sans-serif",
                    userSelect: "none",
                  }}
                >
                  s
                </kbd>
              ) : (
                <kbd
                  suppressHydrationWarning
                  onClick={(e) => {
                    e.stopPropagation();
                    setSearchFocused(false);
                    setSearchQuery("");
                    searchInputRef.current?.blur();
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    height: "18px",
                    padding: "0 5px",
                    fontSize: "10px",
                    fontWeight: 600,
                    color: "#94A3B8",
                    backgroundColor: "var(--color-surface-raised, #F1F5F9)",
                    border: "1px solid var(--color-border, #E2E8F0)",
                    borderRadius: "4px",
                    cursor: "pointer",
                    userSelect: "none",
                  }}
                >
                  ESC
                </kbd>
              )}
            </div>
          </div>

          {/* Results Dropdown Panel */}
          {searchFocused &&
            (searchQuery.trim().length > 0 || searchResults.length > 0) && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 6px)",
                  left: 0,
                  right: 0,
                  backgroundColor: "var(--color-surface, #FFFFFF)",
                  border: "1px solid var(--color-border, #E2E8F0)",
                  borderRadius: "12px",
                  boxShadow:
                    "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
                  maxHeight: "400px",
                  overflowY: "auto",
                  zIndex: 200,
                  padding: "6px",
                  fontFamily: "var(--font-inter)",
                }}
              >
                {searchLoading && searchResults.length === 0 ? (
                  <div
                    style={{
                      padding: "24px 16px",
                      textAlign: "center",
                      color: "#94A3B8",
                      fontSize: "13px",
                    }}
                  >
                    {locale === "vi" ? "Đang tìm kiếm..." : "Searching..."}
                  </div>
                ) : searchResults.length === 0 ? (
                  <div
                    style={{
                      padding: "24px 16px",
                      textAlign: "center",
                      color: "#94A3B8",
                      fontSize: "13px",
                    }}
                  >
                    {locale === "vi"
                      ? `Không tìm thấy kết quả cho "${searchQuery}"`
                      : `No results found for "${searchQuery}"`}
                  </div>
                ) : (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    {searchResults.map((item, idx) => {
                      const isSelected = idx === searchSelectedIndex;
                      const typeLabel =
                        TYPE_LABELS[item.type]?.[
                          locale === "vi" ? "vi" : "en"
                        ] || item.type;
                      return (
                        <div
                          key={`${item.type}-${item.id}`}
                          onClick={() => handleSelectResult(item)}
                          onMouseEnter={() => setSearchSelectedIndex(idx)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "8px 12px",
                            borderRadius: "8px",
                            backgroundColor: isSelected
                              ? "var(--color-surface-raised, #F1F5F9)"
                              : "transparent",
                            cursor: "pointer",
                            transition: "background-color 100ms ease",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                              minWidth: 0,
                            }}
                          >
                            <div
                              style={{
                                width: "28px",
                                height: "28px",
                                borderRadius: "6px",
                                backgroundColor:
                                  "var(--color-surface-raised, #F8FAFC)",
                                border:
                                  "1px solid var(--color-border, #E2E8F0)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                              }}
                            >
                              {TYPE_ICONS[item.type] || (
                                <MagnifyingGlass size={16} />
                              )}
                            </div>
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                minWidth: 0,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: "13px",
                                  fontWeight: 600,
                                  color: "var(--color-text-primary)",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {item.title}
                              </span>
                              {item.subtitle && (
                                <span
                                  style={{
                                    fontSize: "11.5px",
                                    color: "var(--color-text-muted)",
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                  }}
                                >
                                  {item.subtitle}
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 500,
                              color: "#94A3B8",
                              backgroundColor:
                                "var(--color-surface-raised, #F1F5F9)",
                              padding: "2px 6px",
                              borderRadius: "4px",
                              flexShrink: 0,
                              marginLeft: "8px",
                            }}
                          >
                            {typeLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Footer navigation guide */}
                <div
                  style={{
                    marginTop: "6px",
                    paddingTop: "6px",
                    borderTop: "1px solid var(--color-border, #E2E8F0)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingLeft: "8px",
                    paddingRight: "8px",
                    fontSize: "11px",
                    color: "#94A3B8",
                  }}
                >
                  <span>
                    {locale === "vi" ? "Nhấn ↵ để chọn" : "Press ↵ to select"}
                  </span>
                  <span>
                    {locale === "vi" ? "↑↓ để chuyển" : "↑↓ to navigate"}
                  </span>
                  <span>
                    {locale === "vi" ? "ESC để đóng" : "ESC to close"}
                  </span>
                </div>
              </div>
            )}
        </div>

        {/* ── Right Controls: Quick Actions, POS, Schedule, Theme, Notifications & Profile ── */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {/* 1. Feedback Link */}
          <button
            onClick={() => setFeedbackOpen(true)}
            title={locale === "vi" ? "Góp ý" : "Feedback"}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "5px",
              background: "transparent",
              border: "none",
              color: "var(--color-text-secondary)",
              fontSize: "13px",
              fontWeight: 500,
              fontFamily: "var(--font-inter)",
              cursor: "pointer",
              padding: "5px 8px",
              borderRadius: "6px",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor =
                "var(--color-surface-raised)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <ChatTeardropText size={15} weight="regular" />
            <span className="hidden xl:inline">
              {locale === "vi" ? "Góp ý" : "Feedback"}
            </span>
          </button>

          {/* 2. Quick Action: Add Customer & Lead (STUVIN Standard) */}
          {(permissions.some((granted) =>
            matchesScopedPermission(granted, "student.write") ||
            matchesScopedPermission(granted, "customer.write"),
          ) ||
            permissions.some((granted) =>
              matchesScopedPermission(granted, "marketing.manage") ||
              matchesScopedPermission(granted, "lead.write"),
            )) && (
            <div className="hidden lg:flex items-center gap-1.5 pl-1">
              <span className="text-xs text-[var(--text-muted)] font-medium">
                {locale === "vi" ? "Thêm:" : "Add:"}
              </span>
              {permissions.some(
                (granted) =>
                  matchesScopedPermission(granted, "student.write") ||
                  matchesScopedPermission(granted, "customer.write"),
              ) && (
                <button
                  type="button"
                  onClick={() => setQuickAddType("customer")}
                  title={locale === "vi" ? "Thêm khách hàng" : "Add Customer"}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border border-[var(--border-default)] hover:bg-[var(--border-default)]/40 transition-colors cursor-pointer"
                >
                  <Users size={13} weight="bold" />
                  <span>{locale === "vi" ? "+ Khách hàng" : "+ Customer"}</span>
                </button>
              )}
              {permissions.some(
                (granted) =>
                  matchesScopedPermission(granted, "marketing.manage") ||
                  matchesScopedPermission(granted, "lead.write"),
              ) && (
                <button
                  type="button"
                  onClick={() => setQuickAddType("lead")}
                  title={locale === "vi" ? "Thêm khách tiềm năng" : "Add Lead"}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border border-[var(--border-default)] hover:bg-[var(--border-default)]/40 transition-colors cursor-pointer"
                >
                  <Funnel size={13} weight="bold" />
                  <span>{locale === "vi" ? "+ Khách tiềm năng" : "+ Lead"}</span>
                </button>
              )}
            </div>
          )}

          {/* 3. POS Button */}
          {activeApps["app-pos"] === true &&
            _featureFlags.feature_pos_enabled !== false &&
            permissions.some((granted) =>
              matchesScopedPermission(granted, "pos.write"),
            ) && (
              <Link
                suppressHydrationWarning
                href="/pos"
                title={locale === "vi" ? "Bán hàng tại quầy (POS)" : "Point of Sale (POS)"}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold font-inter no-underline transition-colors cursor-pointer !text-[var(--brand-primary)] hover:!text-[var(--brand-primary)] ${
                  isPosActive
                    ? "!bg-[var(--brand-surface)]"
                    : "hover:!bg-[var(--brand-surface)]"
                }`}
              >
                <Storefront size={14} weight="bold" />
                <span>{locale === "vi" ? "Bán hàng" : "POS"}</span>
              </Link>
            )}

          {/* 4. Schedule Button */}
          {activeApps["app-classes"] === true &&
            permissions.some((granted) =>
              matchesScopedPermission(granted, "class.read"),
            ) && (
              <Link
                suppressHydrationWarning
                href="/schedule"
                title={locale === "vi" ? "Lịch học" : "Schedule"}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold font-inter no-underline transition-colors cursor-pointer !text-[var(--brand-primary)] hover:!text-[var(--brand-primary)] ${
                  isScheduleActive
                    ? "!bg-[var(--brand-surface)]"
                    : "hover:!bg-[var(--brand-surface)]"
                }`}
              >
                <CalendarBlank size={14} weight="bold" />
                <span>{locale === "vi" ? "Lịch học" : "Schedule"}</span>
              </Link>
            )}

          {/* Theme mode toggle */}
          <button
            onClick={toggleTheme}
            aria-label={locale === "vi" ? "Chuyển giao diện sáng/tối" : "Toggle theme"}
            title={
              mounted
                ? locale === "vi"
                  ? `Giao diện: ${theme === "dark" ? "Tối" : theme === "light" ? "Sáng" : "Hệ thống"}`
                  : `Mode: ${theme}`
                : locale === "vi"
                  ? "Chuyển giao diện"
                  : "Toggle theme"
            }
            style={{
              width: "32px",
              height: "32px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "transparent",
              cursor: "pointer",
              color: "var(--color-text-secondary)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor =
                "var(--color-surface-raised)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            {!mounted ? (
              <Desktop size={16} weight="bold" />
            ) : theme === "dark" ? (
              <Sun size={16} weight="bold" style={{ color: "#F59E0B" }} />
            ) : theme === "system" ? (
              <Desktop
                size={16}
                weight="bold"
                style={{ color: "var(--color-accent)" }}
              />
            ) : (
              <Moon size={16} weight="bold" />
            )}
          </button>

          {/* Notification Bell */}
          <div ref={notifRef} style={{ position: "relative" }}>
            <button
              onClick={() => setNotificationsOpen((prev) => !prev)}
              aria-label={`${locale === "vi" ? "Thông báo" : "Notifications"}${liveUnreadCount > 0 ? ` (${liveUnreadCount})` : ""}`}
              style={{
                position: "relative",
                width: "32px",
                height: "32px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: "6px",
                border: "none",
                backgroundColor: notificationsOpen
                  ? "var(--color-surface-raised, #F1F5F9)"
                  : "transparent",
                cursor: "pointer",
                color: notificationsOpen
                  ? "var(--color-primary, #4F46E5)"
                  : "var(--color-text-secondary)",
                transition: "all 150ms ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor =
                  "var(--color-surface-raised)";
              }}
              onMouseLeave={(e) => {
                if (!notificationsOpen)
                  e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <Bell size={17} weight={notificationsOpen ? "fill" : "bold"} />
              {liveUnreadCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: "3px",
                    right: "3px",
                    minWidth: "14px",
                    height: "14px",
                    padding: "0 3px",
                    borderRadius: "10px",
                    backgroundColor: "#EF4444",
                    color: "white",
                    fontSize: "8.5px",
                    fontWeight: 700,
                    lineHeight: 1,
                    border: "1.5px solid var(--color-surface, #FFFFFF)",
                  }}
                >
                  {liveUnreadCount > 9 ? "9+" : liveUnreadCount}
                </span>
              )}
            </button>

            {/* Notifications Popover */}
            <NotificationsPopover
              open={notificationsOpen}
              onClose={() => setNotificationsOpen(false)}
            />
          </div>

          {/* User Account Dropdown Menu */}
          <div ref={userRef} style={{ position: "relative" }}>
            <button
              onClick={() => setUserDropdownOpen(!userDropdownOpen)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                padding: "4px 8px",
                borderRadius: "6px",
                color: "var(--color-text-primary)",
                fontSize: "13px",
                fontFamily: "var(--font-inter)",
                fontWeight: 500,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor =
                  "var(--color-surface-raised)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              <div
                style={{
                  width: "26px",
                  height: "26px",
                  borderRadius: "50%",
                  backgroundColor: "var(--color-surface-raised)",
                  border: "1px solid var(--color-border)",
                  color: "var(--color-text-primary)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 600,
                  fontSize: "12px",
                }}
              >
                <User size={15} weight="bold" />
              </div>
              <span>{userDisplayName}</span>
              <CaretDown
                size={12}
                weight="bold"
                color="var(--color-text-muted)"
              />
            </button>

            {/* User Account Dropdown */}
            {userDropdownOpen && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 6px)",
                  right: 0,
                  minWidth: "210px",
                  backgroundColor: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  borderRadius: "12px",
                  boxShadow: "var(--shadow-dropdown)",
                  zIndex: 50,
                  padding: "6px",
                  fontFamily: "var(--font-inter)",
                }}
              >
                {/* 1. Manage account */}
                <Link
                  href="/account"
                  onClick={() => setUserDropdownOpen(false)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "9px 12px",
                    borderRadius: "6px",
                    color: "var(--color-primary, #4F46E5)",
                    fontSize: "13px",
                    fontWeight: 600,
                    textDecoration: "none",
                    transition: "background-color 150ms",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor =
                      "var(--color-surface-raised)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <User
                    size={16}
                    weight="bold"
                    color="var(--color-primary, #4F46E5)"
                  />
                  <span>{locale === "vi" ? "Quản lý tài khoản" : "Manage account"}</span>
                </Link>

                {/* 2. Chọn ngôn ngữ (Language Selector) */}
                <div>
                  <button
                    type="button"
                    onClick={() => setLangSubmenuOpen(!langSubmenuOpen)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: langSubmenuOpen
                        ? "var(--color-surface-raised)"
                        : "transparent",
                      color: "var(--color-text-primary)",
                      fontSize: "13px",
                      fontWeight: 500,
                      cursor: "pointer",
                      fontFamily: "var(--font-inter)",
                      textAlign: "left",
                      transition: "background-color 150ms",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor =
                        "var(--color-surface-raised)";
                    }}
                    onMouseLeave={(e) => {
                      if (!langSubmenuOpen)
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
                      <span>
                        {locale === "vi" ? "🇻🇳 Tiếng Việt" : "🇺🇸 English"}
                      </span>
                    </div>
                    <CaretRight
                      size={13}
                      weight="bold"
                      color="var(--color-text-muted)"
                    />
                  </button>

                  {langSubmenuOpen && (
                    <div
                      style={{
                        padding: "4px",
                        margin: "2px 0 4px 14px",
                        backgroundColor: "var(--color-surface-raised)",
                        borderRadius: "8px",
                        border: "1px solid var(--color-border)",
                      }}
                    >
                      <button
                        onClick={() => setLocaleCookie("en")}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          width: "100%",
                          padding: "6px 10px",
                          border: "none",
                          borderRadius: "4px",
                          backgroundColor:
                            locale === "en"
                              ? "var(--color-primary-light)"
                              : "transparent",
                          color:
                            locale === "en"
                              ? "var(--color-primary)"
                              : "var(--color-text-primary)",
                          fontSize: "12.5px",
                          cursor: "pointer",
                        }}
                      >
                        <span>🇺🇸 English</span>
                        {locale === "en" && <Check size={13} weight="bold" />}
                      </button>
                      <button
                        onClick={() => setLocaleCookie("vi")}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          width: "100%",
                          padding: "6px 10px",
                          border: "none",
                          borderRadius: "4px",
                          backgroundColor:
                            locale === "vi"
                              ? "var(--color-primary-light)"
                              : "transparent",
                          color:
                            locale === "vi"
                              ? "var(--color-primary)"
                              : "var(--color-text-primary)",
                          fontSize: "12.5px",
                          cursor: "pointer",
                        }}
                      >
                        <span>🇻🇳 Tiếng Việt</span>
                        {locale === "vi" && <Check size={13} weight="bold" />}
                      </button>
                    </div>
                  )}
                </div>

                {/* 3. Clock in / Clock out */}
                <button
                  type="button"
                  onClick={() => {
                    setUserDropdownOpen(false);
                    setClockInOpen(true);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "6px",
                    border: "none",
                    backgroundColor: "transparent",
                    color: "var(--color-text-primary)",
                    fontSize: "13px",
                    fontWeight: 500,
                    cursor: "pointer",
                    fontFamily: "var(--font-inter)",
                    textAlign: "left",
                    transition: "background-color 150ms",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor =
                      "var(--color-surface-raised)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <Clock size={16} weight="regular" />
                  <span>{locale === "vi" ? "Chấm công vào / ra" : "Clock in / Clock out"}</span>
                </button>

                {/* 4. Support */}
                <button
                  type="button"
                  onClick={() => {
                    setUserDropdownOpen(false);
                    setFeedbackOpen(true);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "6px",
                    border: "none",
                    backgroundColor: "transparent",
                    color: "var(--color-text-primary)",
                    fontSize: "13px",
                    fontWeight: 500,
                    cursor: "pointer",
                    fontFamily: "var(--font-inter)",
                    textAlign: "left",
                    transition: "background-color 150ms",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor =
                      "var(--color-surface-raised)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <Question size={16} weight="regular" />
                  <span>{locale === "vi" ? "Hỗ trợ" : "Support"}</span>
                </button>

                <div
                  style={{
                    height: "1px",
                    backgroundColor: "var(--color-border)",
                    margin: "4px 0",
                  }}
                />

                {/* 5. Sign Out */}
                <button
                  type="button"
                  onClick={handleSignOut}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "6px",
                    border: "none",
                    backgroundColor: "transparent",
                    color: "var(--color-danger, #EF4444)",
                    fontSize: "13px",
                    fontWeight: 500,
                    cursor: "pointer",
                    fontFamily: "var(--font-inter)",
                    textAlign: "left",
                    transition: "background-color 150ms",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor =
                      "var(--color-danger-bg, #FEF2F2)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <SignOut size={16} weight="regular" />
                  <span>{locale === "vi" ? "Đăng xuất" : "Sign Out"}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
    </>
  );
}
