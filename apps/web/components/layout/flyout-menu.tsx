"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { NavItemConfig, isRouteActive } from "@/lib/config/navigation";
import { CaretRight } from "@phosphor-icons/react";

interface FlyoutMenuProps {
  parentItem: NavItemConfig;
  childrenItems: NavItemConfig[];
  tNav: (key: string) => string;
  onClose?: () => void;
}

function safeTranslate(
  tNav: (key: string) => string,
  key: string,
  fallback?: string,
): string {
  try {
    const res = tNav(key);
    if (res && res !== key) return res;
    return fallback || key;
  } catch {
    return fallback || key;
  }
}

export function FlyoutMenu({
  parentItem,
  childrenItems,
  tNav,
  onClose,
}: FlyoutMenuProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentUrl = searchParams?.toString()
    ? `${pathname}?${searchParams.toString()}`
    : pathname;

  // Group items by sectionHeader (if any)
  const isMultiSection = childrenItems.some((item) => item.sectionHeader);
  const isLargeMenu = childrenItems.length > 12;

  // Group items preserving order
  const sections: Array<{ header: string | null; items: NavItemConfig[] }> = [];
  let currentHeader: string | null = null;
  let currentGroup: NavItemConfig[] = [];

  for (const item of childrenItems) {
    const h = item.sectionHeader || null;
    if (h !== currentHeader) {
      if (currentGroup.length > 0) {
        sections.push({ header: currentHeader, items: currentGroup });
      }
      currentHeader = h;
      currentGroup = [item];
    } else {
      currentGroup.push(item);
    }
  }
  if (currentGroup.length > 0) {
    sections.push({ header: currentHeader, items: currentGroup });
  }

  return (
    <div
      style={{
        width: isLargeMenu ? "520px" : isMultiSection ? "240px" : "210px",
        maxWidth: "100%",
        maxHeight: "calc(100vh - 24px)",
        overflowY: "auto",
        backgroundColor: "var(--color-surface, #FFFFFF)",
        border: "1px solid var(--color-border, #E2E8F0)",
        borderRadius: "10px",
        boxShadow:
          "0 12px 28px -4px rgba(0, 0, 0, 0.16), 0 4px 12px -2px rgba(0, 0, 0, 0.08)",
        padding: "8px 6px",
        fontFamily: "var(--font-inter)",
        animation: "flyoutIn 120ms cubic-bezier(0.16, 1, 0.3, 1)",
        pointerEvents: "auto",
        margin: 0,
      }}
    >
      <style>{`
        @keyframes flyoutIn {
          from { opacity: 0; transform: translateX(-4px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>

      {/* Parent section header */}
      <div
        style={{
          padding: "4px 10px 8px",
          borderBottom: "1px solid var(--color-border, #E2E8F0)",
          marginBottom: "6px",
          fontSize: "11px",
          fontWeight: 700,
          color: "var(--color-text-muted, #64748B)",
          textTransform: "uppercase",
          letterSpacing: "0.05em",
        }}
      >
        {safeTranslate(tNav, parentItem.labelKey, parentItem.label)}
      </div>

      {/* Multi-column grid for large settings menu, single column for standard menus */}
      <div
        style={{
          display: isLargeMenu ? "grid" : "flex",
          gridTemplateColumns: isLargeMenu ? "1fr 1fr" : undefined,
          flexDirection: isLargeMenu ? undefined : "column",
          gap: isLargeMenu ? "12px 16px" : "6px",
        }}
      >
        {sections.map((section, sIdx) => (
          <div
            key={sIdx}
            style={{ display: "flex", flexDirection: "column", gap: "2px" }}
          >
            {section.header && (
              <div
                style={{
                  fontSize: "10.5px",
                  fontWeight: 700,
                  color: "var(--color-text-secondary, #475569)",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  padding: "6px 8px 3px",
                  marginTop: sIdx > 0 && !isLargeMenu ? "4px" : "0",
                  borderTop:
                    sIdx > 0 && !isLargeMenu
                      ? "1px solid var(--color-border, #E2E8F0)"
                      : "none",
                }}
              >
                {safeTranslate(
                  tNav,
                  `sectionHeaders.${section.header}`,
                  section.header,
                )}
              </div>
            )}

            {section.items.map((child) => {
              const isActive = isRouteActive(currentUrl, child);
              const IconComponent = child.icon;
              const label = safeTranslate(tNav, child.labelKey, child.label);

              return (
                <Link
                  key={child.id}
                  href={child.route}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onClose?.()}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "7px 8px",
                    minHeight: "44px",
                    borderRadius: "6px",
                    color: isActive
                      ? "var(--color-primary, #4F46E5)"
                      : "var(--color-text-primary, #0F172A)",
                    backgroundColor: isActive
                      ? "var(--color-primary-light, #EEF2FF)"
                      : "transparent",
                    fontSize: "12.5px",
                    fontWeight: isActive ? 600 : 500,
                    textDecoration: "none",
                    transition: "background-color 150ms ease, color 150ms ease",
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive)
                      e.currentTarget.style.backgroundColor =
                        "var(--color-surface-raised, #F8FAFC)";
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive)
                      e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "7px",
                      minWidth: 0,
                      overflow: "hidden",
                    }}
                  >
                    {IconComponent && typeof IconComponent !== "string" ? (
                      <IconComponent
                        size={15}
                        weight={isActive ? "bold" : "regular"}
                        style={{ flexShrink: 0 }}
                      />
                    ) : null}
                    <span
                      style={{
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {label}
                    </span>
                  </div>
                  {isActive && (
                    <CaretRight
                      size={11}
                      weight="bold"
                      color="var(--color-primary, #4F46E5)"
                      style={{ flexShrink: 0 }}
                    />
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
