"use client";

import React, { useState } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { getMobileAppDownloads } from "@/lib/mobile-app-download";

export function CustomerAppDownloadBanner() {
  const t = useTranslations("customerClasses");
  const [dismissed, setDismissed] = useState(false);
  const downloads = getMobileAppDownloads({
    ios: process.env.NEXT_PUBLIC_IOS_APP_STORE_URL,
    android: process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL,
  });

  if (dismissed || (!downloads.ios && !downloads.android)) return null;

  return (
    <section
      aria-label={t("appDownloadTitle")}
      className="relative bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-6 shadow-[var(--shadow-card)] overflow-hidden flex flex-col sm:flex-row items-center justify-between gap-6"
    >
      {/* Dismiss Button */}
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="absolute top-4 right-4 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer bg-transparent border-none transition-colors"
        aria-label={t("appDownloadDismiss")}
      >
        <X size={16} />
      </button>

      {/* Left Info & Badges */}
      <div className="flex items-start gap-4">
        {/* App Logo Icon */}
        <div className="w-12 h-12 rounded-2xl bg-white border border-[var(--border-default)] flex items-center justify-center p-2 shadow-xs shrink-0 overflow-hidden">
          <img
            src="/logo-icon.png"
            alt="STUVIN"
            className="w-full h-full object-contain"
          />
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-extrabold text-[var(--text-primary)] font-manrope">
            {t("appDownloadTitle")}
          </h3>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* App Store Badge */}
            {downloads.ios && (
              <a
                href={downloads.ios}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("appDownloadAppStore")}
                className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-black hover:bg-neutral-800 transition-all shadow-xs border border-neutral-800 shrink-0 text-decoration-none group"
                style={{ color: "#ffffff", backgroundColor: "#000000" }}
              >
                <svg
                  className="w-5 h-5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                  style={{ fill: "#ffffff", color: "#ffffff" }}
                >
                  <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.62-.75 1.04-1.8 0.92-2.85-.9.04-1.99.6-2.63 1.35-.57.65-1.07 1.71-.93 2.73 1.01.08 2.02-.48 2.64-1.23z" />
                </svg>
                <div className="flex flex-col text-left leading-none select-none">
                  <span
                    className="text-[10px] font-normal leading-tight text-slate-300"
                    style={{ color: "#cbd5e1" }}
                  >
                    {t("appDownloadAppStoreSubtitle")}
                  </span>
                  <span
                    className="text-[13px] font-bold leading-tight text-white font-manrope tracking-tight mt-0.5"
                    style={{ color: "#ffffff" }}
                  >
                    {t("appDownloadAppStoreTitle")}
                  </span>
                </div>
              </a>
            )}

            {/* Google Play Badge */}
            {downloads.android && (
              <a
                href={downloads.android}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("appDownloadGooglePlay")}
                className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-black hover:bg-neutral-800 transition-all shadow-xs border border-neutral-800 shrink-0 text-decoration-none group"
                style={{ color: "#ffffff", backgroundColor: "#000000" }}
              >
                <svg
                  className="w-5 h-5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M3.609 1.814A1.59 1.59 0 0 0 3.389 2.628v18.744c0 .3.08.58.22.814l.05.045 10.5-10.5v-.262L3.659 1.769l-.05.045z"
                    fill="#00C3FF"
                  />
                  <path
                    d="M17.659 15.17l-3.5-3.5v-.262l3.5-3.5.08.046 4.15 2.36a1.27 1.27 0 0 1 0 2.22l-4.15 2.36-.08.046z"
                    fill="#FFC400"
                  />
                  <path
                    d="M14.159 11.408l-10.5 10.5a1.59 1.59 0 0 0 .82.22c.48 0 .97-.15 1.38-.39l11.83-6.83-3.53-3.5z"
                    fill="#FF3A44"
                  />
                  <path
                    d="M14.159 12.592l3.53-3.5-11.83-6.84c-.41-.24-.9-.39-1.38-.39a1.59 1.59 0 0 0-.82.22l10.5 10.51z"
                    fill="#00E676"
                  />
                </svg>
                <div className="flex flex-col text-left leading-none select-none">
                  <span
                    className="text-[9px] font-semibold tracking-wider uppercase leading-tight text-slate-300"
                    style={{ color: "#cbd5e1" }}
                  >
                    {t("appDownloadGooglePlaySubtitle")}
                  </span>
                  <span
                    className="text-[13px] font-bold leading-tight text-white font-manrope tracking-tight mt-0.5"
                    style={{ color: "#ffffff" }}
                  >
                    {t("appDownloadGooglePlayTitle")}
                  </span>
                </div>
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
