"use client";

import React, { useState, Suspense, useEffect } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { CreateClassView } from "./components/create-class-view";
import { TuitionLedgersView } from "./components/tuition-ledgers-view";

import { useStudioPermissions } from "@/components/studio-permissions";
import { matchesScopedPermission } from "@stuvin/auth/permission-match";

function ClassesContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const isEn = locale === "en";

  const activeTab =
    searchParams.get("tab") === "tuition" ? "tuition" : "classes";
  const isCreateParam =
    searchParams.get("create") === "true" ||
    searchParams.get("action") === "create";
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(isCreateParam);

  const permissions = useStudioPermissions();
  const has = (required: string) =>
    permissions.some((granted) => matchesScopedPermission(granted, required));
  const canCreateClass = has("class.write");
  const canConfigureTuition = has("class.write") || has("finance.write");

  useEffect(() => {
    if (isCreateParam) {
      setIsCreateModalOpen(true);
    }
  }, [isCreateParam]);

  // Redirect to Schedule if not on tuition tab and not creating a class
  useEffect(() => {
    if (activeTab !== "tuition" && !isCreateParam) {
      router.replace("/schedule");
    }
  }, [activeTab, isCreateParam, router]);

  const handleCloseCreateModal = () => {
    setIsCreateModalOpen(false);
    if (searchParams.get("create") || searchParams.get("action")) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("create");
      params.delete("action");
      const newQuery = params.toString() ? `?${params.toString()}` : "";
      router.replace(`${pathname}${newQuery}`);
    }
  };

  if (isCreateModalOpen && !canCreateClass) {
    return (
      <div role="alert" className="space-y-3 p-6">
        <p>
          {isEn
            ? "You do not have permission to create classes."
            : "Bạn không có quyền tạo lớp học."}
        </p>
        <button
          type="button"
          onClick={handleCloseCreateModal}
          className="underline"
        >
          {isEn ? "Back to schedule" : "Quay lại lịch học"}
        </button>
      </div>
    );
  }

  if (isCreateModalOpen) {
    return (
      <CreateClassView
        onBack={handleCloseCreateModal}
        onSuccess={() => {
          handleCloseCreateModal();
          router.push("/schedule");
        }}
        isEn={isEn}
      />
    );
  }

  if (activeTab === "tuition") {
    return (
      <div className="space-y-5 font-inter max-w-full">
        <TuitionLedgersView
          canWrite={canConfigureTuition}
          canReadRoster={has("finance.read")}
          canCollect={has("finance.write")}
          canSendReceipt={has("finance.write")}
          isEn={isEn}
        />
      </div>
    );
  }

  return (
    <div className="p-12 text-center text-xs text-gray-400">
      {isEn
        ? "Redirecting to Schedule..."
        : "Đang chuyển hướng sang Lịch học..."}
    </div>
  );
}

export default function ClassesPage() {
  const locale = useLocale();
  const isEn = locale === "en";
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-xs text-[var(--text-muted)]">
          {isEn ? "Loading..." : "Đang tải..."}
        </div>
      }
    >
      <ClassesContent />
    </Suspense>
  );
}
