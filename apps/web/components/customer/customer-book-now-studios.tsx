"use client";

/**
 * apps/web/components/customer/customer-book-now-studios.tsx
 *
 * "Book now" Studio Strip matching STUVIN Customer Dashboard (Screenshots 2 & 3).
 * Displays a horizontal scrollable row of studios the customer is enrolled in.
 * Clicking on any studio navigates to its public booking page (/u/[slug]).
 */

import React from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Buildings, SpinnerGap } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { authClient } from "@/lib/auth-client";

interface CustomerStudioItem {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
  timezone?: string;
  currency?: string;
}

export function CustomerBookNowStudios() {
  const t = useTranslations("customerClasses");
  const { data: session, isPending } = authClient.useSession();
  const { data, isLoading, error, refetch } = useQuery<{
    success?: boolean;
    studios: CustomerStudioItem[];
  }>({
    queryKey: ["customer-studios", session?.user.id],
    enabled: Boolean(session?.user.id),
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/customer/studios", { signal });
      if (!res.ok) throw new Error("Không thể tải studio. Vui lòng thử lại.");
      return res.json();
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  const studios = data?.studios || [];

  // Dynamic gradient colors for studios without logos
  const studioColors = [
    "from-indigo-500 to-purple-600",
    "from-teal-500 to-emerald-600",
    "from-rose-500 to-orange-500",
    "from-blue-500 to-cyan-600",
    "from-amber-500 to-yellow-600",
  ];

  return (
    <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 shadow-[var(--shadow-card)]">
      <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope mb-4">
        {t("bookNowStudiosTitle")}
      </h2>

      {error ? (
        <div role="alert" className="text-xs">
          {error.message}
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => void refetch()}
          >
            Thử lại studio
          </button>
        </div>
      ) : isLoading || isPending ? (
        <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-muted)]">
          <SpinnerGap
            size={18}
            className="animate-spin text-[var(--brand-primary)]"
          />
          <span>{t("bookNowStudiosLoading")}</span>
        </div>
      ) : studios.length === 0 ? (
        <div className="py-4 text-center">
          <Buildings
            size={28}
            className="mx-auto text-[var(--text-muted)] mb-1.5 opacity-60"
          />
          <p className="text-xs text-[var(--text-muted)]">
            {t("bookNowStudiosEmpty")}
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-6 overflow-x-auto pb-2 scrollbar-thin">
          {studios.map((studio, index) => {
            const colorClass = studioColors[index % studioColors.length];
            const initial = studio.name.trim().charAt(0).toUpperCase();

            return (
              <Link
                key={studio.id}
                href={`/u/${studio.slug}`}
                className="group flex flex-col items-center text-decoration-none min-w-[76px] max-w-[90px] shrink-0 cursor-pointer"
                title={`Đặt chỗ tại ${studio.name}`}
              >
                {/* Circular Studio Avatar */}
                <div className="w-14 h-14 rounded-full border-2 border-[var(--border-default)] group-hover:border-[var(--brand-primary)] bg-[var(--bg-surface)] flex items-center justify-center overflow-hidden shadow-xs group-hover:scale-105 group-hover:shadow-md transition-all duration-200">
                  {studio.logo ? (
                    <img
                      src={studio.logo}
                      alt={studio.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div
                      className={`w-full h-full bg-gradient-to-br ${colorClass} text-white font-extrabold text-lg flex items-center justify-center font-manrope`}
                    >
                      {initial}
                    </div>
                  )}
                </div>

                {/* Studio Name */}
                <span className="text-[11px] font-semibold text-center text-[var(--text-secondary)] group-hover:text-[var(--brand-text)] line-clamp-2 leading-tight mt-2 transition-colors">
                  {studio.name}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
