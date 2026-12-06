"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useStudioIdentity, useStudioPermissions } from "@/components/studio-permissions";
import { matchesScopedPermission } from "@stuvin/auth/permission-match";
import {
  Plus,
  PencilSimple,
  Trash,
  Users,
  DotsThreeVertical,
  CaretDown,
  CaretUp,
} from "@phosphor-icons/react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CreateTuitionView,
  type TuitionLedgerData,
} from "./create-tuition-view";
import {
  tuitionConfigurationListSchema,
  readPendingTuitionConfiguration,
  sendTuitionConfiguration,
  type PendingTuitionConfiguration,
} from "@/lib/tuition-configuration-client";
import { TuitionRosterView } from "./tuition-roster-view";

interface TuitionLedgerItem extends TuitionLedgerData {
  status: string;
  createdAt: string;
  _count: { classSchedules: number; entries: number };
}

interface TuitionLedgersViewProps {
  canWrite: boolean;
  canReadRoster?: boolean;
  canCollect?: boolean;
  canSendReceipt?: boolean;
  isEn?: boolean;
}

class TuitionLedgerLoadError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | undefined) {
    super(message);
  }
}

export function TuitionLedgersView(props: TuitionLedgersViewProps) {
  const identity = useStudioIdentity();
  if (!identity) return <p role="status" className="p-6">{(props.isEn ?? true) ? "Reload to identify your studio and session." : "Tải lại trang để xác định studio và phiên đăng nhập."}</p>;
  return <TuitionLedgersContent key={JSON.stringify([identity.organizationId, identity.viewerUserId])} {...props} />;
}

function TuitionLedgersContent({
  canWrite,
  canReadRoster = false,
  canCollect = false,
  canSendReceipt = false,
  isEn = true,
}: TuitionLedgersViewProps) {
  const queryClient = useQueryClient();
  const identity = useStudioIdentity();
  const permissions = useStudioPermissions();
  const canManageApps = permissions.some(grant => matchesScopedPermission(grant, "org.settings.write"));
  const [viewMode, setViewMode] = useState<"list" | "create" | "edit">("list");
  const [editingLedger, setEditingLedger] = useState<TuitionLedgerItem | null>(
    null,
  );
  const [subTab, setSubTab] = useState<"configs" | "roster">("configs");
  const effectiveSubTab = canReadRoster ? subTab : "configs";

  // Search & menu state
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  React.useEffect(() => {
    const handleOutside = () => setActiveMenuId(null);
    document.addEventListener("click", handleOutside);
    return () => document.removeEventListener("click", handleOutside);
  }, []);

  // 1. Fetch Tuition Ledgers
  const {
    data: ledgersData,
    isLoading: isLoadingLedgers,
    error: ledgerError,
    refetch: reloadLedgers,
  } = useQuery({
    queryKey: ["tuition-ledgers", identity?.organizationId, identity?.viewerUserId],
    enabled: identity !== null,
    queryFn: async () => {
      const res = await fetch("/api/tuition-ledgers");
      if (!res.ok) {
        const payload: unknown = await res.json().catch(() => null);
        const details = payload !== null && typeof payload === "object" && !Array.isArray(payload)
          ? payload as Record<string, unknown> : {};
        throw new TuitionLedgerLoadError(
          typeof details.error === "string" ? details.error : "Không tải được danh mục sổ học phí.",
          res.status,
          typeof details.code === "string" ? details.code : undefined,
        );
      }
      const parsed = tuitionConfigurationListSchema.safeParse(
        await res.json().catch(() => null),
      );
      if (!parsed.success || parsed.data.organizationId !== identity?.organizationId || parsed.data.viewerUserId !== identity?.viewerUserId)
        throw new Error(
          "Chưa tải được dữ liệu cấu hình hợp lệ. Vui lòng tải lại.",
        );
      return parsed.data;
    },
    retry: (count, error) => !(error instanceof TuitionLedgerLoadError && [401, 403, 404].includes(error.status)) && count < 1,
  });

  const [pending, setPending] = useState<PendingTuitionConfiguration | null>(
    null,
  );
  const [storageError, setStorageError] = useState("");
  const [storageReady, setStorageReady] = useState(false);
  const refreshPending = React.useCallback(() => {
    if (!ledgersData) return;
    try {
      setPending(
        readPendingTuitionConfiguration(
          ledgersData.organizationId,
          ledgersData.viewerUserId,
        ),
      );
      setStorageReady(true);
      setStorageError("");
    } catch {
      setStorageError(
        "Không thể đọc lần lưu đang chờ. Kiểm tra quyền lưu trữ của trình duyệt.",
      );
      setStorageReady(false);
    }
  }, [ledgersData]);
  React.useEffect(() => {
    refreshPending();
    window.addEventListener("storage", refreshPending);
    return () => window.removeEventListener("storage", refreshPending);
  }, [refreshPending]);
  const deleteMutation = useMutation({
    mutationFn: async (ledger: TuitionLedgerItem | null) => {
      if (!ledgersData) throw new Error("Chưa tải được studio.");
      const saved = readPendingTuitionConfiguration(
        ledgersData.organizationId,
        ledgersData.viewerUserId,
      );
      if (ledger && saved)
        throw new Error(
          "Có lần lưu khác đang chờ. Đối chiếu lần lưu đó trước.",
        );
      const command =
        saved ??
        (ledger
          ? {
              schemaVersion: 1 as const,
              organizationId: ledgersData.organizationId,
              viewerUserId: ledgersData.viewerUserId,
              command: {
                operation: "ARCHIVE" as const,
                id: ledger.id,
                input: {
                  commandKey: crypto.randomUUID(),
                  expectedVersion: ledger.configurationVersion,
                },
              },
            }
          : null);
      if (!command) throw new Error("Không có lần lưu đang chờ.");
      setPending(command);
      try {
        return await sendTuitionConfiguration(command);
      } finally {
        refreshPending();
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tuition-ledgers"] });
    },
  });

  const configurationActionsDisabled =
    !storageReady || pending !== null || deleteMutation.isPending;
  const ledgers = ledgersData?.data || [];
  const sortedLedgers = [...ledgers].sort((a, b) => {
    return sortAsc
      ? a.name.localeCompare(b.name)
      : b.name.localeCompare(a.name);
  });

  // Sub-view: Create / Edit
  if (!identity) return <p role="status" className="p-6">{isEn ? "Reload to identify your studio and session." : "Tải lại trang để xác định studio và phiên đăng nhập."}</p>;
  if (
    canWrite &&
    ledgersData &&
    (viewMode === "create" || viewMode === "edit")
  ) {
    return (
      <CreateTuitionView
        key={editingLedger?.id ?? "create"}
        initialData={editingLedger}
        organizationId={ledgersData!.organizationId}
        viewerUserId={ledgersData!.viewerUserId}
        timezone={ledgersData!.timezone}
        defaultCurrency={ledgersData!.currency}
        onBack={() => {
          refreshPending();
          setViewMode("list");
          setEditingLedger(null);
        }}
        onSuccess={() => {
          refreshPending();
          setViewMode("list");
          setEditingLedger(null);
        }}
        isEn={isEn}
      />
    );
  }

  return (
    <div className="space-y-6">
      {pending ? (
        <div
          role="status"
          className="rounded-lg border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] p-4 text-sm"
        >
          <p>
            {isEn
              ? "A configuration save is awaiting confirmation. Reconcile it before making further changes."
              : "Có lần lưu cấu hình đang chờ xác nhận. Đối chiếu trước khi thay đổi tiếp."}
          </p>
          <button
            type="button"
            disabled={!canWrite || deleteMutation.isPending}
            onClick={() => deleteMutation.mutate(null)}
            className="mt-2 font-semibold text-[var(--brand-text)]"
          >
            {isEn ? "Retry pending save" : "Đối chiếu lần lưu đang chờ"}
          </button>
        </div>
      ) : null}
      {storageError || deleteMutation.isError ? (
        <p
          role="alert"
          className="rounded-lg bg-[var(--state-danger-bg)] p-3 text-sm text-[var(--state-danger-text)] border border-[var(--state-danger-border)]"
        >
          {storageError || deleteMutation.error?.message}
        </p>
      ) : null}
      {/* ── TOP HEADER (Matching STUVIN media_1791566350719.png) ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight font-manrope">
            {isEn ? "Tuition ledgers" : "Sổ học phí"}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {/* Sub-tab switcher */}
          <div className="flex items-center p-1 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSubTab("configs")}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                effectiveSubTab === "configs"
                  ? "bg-[var(--bg-surface)] text-[var(--brand-text)] shadow-xs font-bold"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {isEn ? "Tuition ledgers" : "Danh mục sổ học phí"}
            </button>
            {canReadRoster && (
              <button
                type="button"
                onClick={() => setSubTab("roster")}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  effectiveSubTab === "roster"
                    ? "bg-[var(--bg-surface)] text-[var(--brand-text)] shadow-xs font-bold"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {isEn ? "Student Roster" : "Sổ thu học viên"}
              </button>
            )}
          </div>

          {canWrite && (
            <button
              type="button"
              disabled={configurationActionsDisabled}
              onClick={() => {
                setEditingLedger(null);
                if (!storageReady || pending || deleteMutation.isPending)
                  return;
                setViewMode("create");
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white shadow-xs transition cursor-pointer"
            >
              <Plus size={16} weight="bold" />
              <span>
                {isEn ? "Add new tuition ledger" : "Tạo sổ học phí mới"}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* ── TAB 1: TUITION LEDGERS TABLE (Matches STUVIN media_1791566350719.png) ── */}
      {effectiveSubTab === "configs" && (
        <div className="space-y-4">
          <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)] shadow-xs overflow-hidden">
            {/* Table Header matching STUVIN */}
            <div className="bg-[var(--bg-surface-muted)] border-b border-[var(--border-default)] px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => setSortAsc(!sortAsc)}
                className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer font-semibold text-xs"
              >
                <span>{isEn ? "Tuition ledger name" : "Tên sổ học phí"}</span>
                {sortAsc ? (
                  <CaretDown size={13} weight="bold" />
                ) : (
                  <CaretUp size={13} weight="bold" />
                )}
              </button>
              <span className="w-8"></span>
            </div>

            {/* Table Body */}
            {isLoadingLedgers ? (
              <div className="p-12 text-center text-xs text-[var(--text-muted)]">
                {isEn
                  ? "Loading tuition ledgers..."
                  : "Đang tải danh sách sổ học phí..."}
              </div>
            ) : ledgerError ? (
              <div role="alert" className="p-6 text-sm text-[var(--state-danger-text)]">
                <p>
                  {ledgerError instanceof TuitionLedgerLoadError ? ledgerError.message : isEn
                    ? "Could not load tuition ledgers."
                    : "Không tải được danh mục sổ học phí."}
                </p>
                {ledgerError instanceof TuitionLedgerLoadError && ledgerError.code === "APP_TUITIONS_DISABLED" ? (
                  canManageApps ? (
                    <Link href="/apps" className="mt-2 inline-block underline">
                      {isEn ? "Open Apps to enable Tuitions" : "Mở Ứng dụng để bật Tuitions"}
                    </Link>
                  ) : (
                    <p className="mt-2">{isEn ? "Ask your studio administrator to enable Tuitions." : "Liên hệ quản trị viên studio để bật Tuitions."}</p>
                  )
                ) : null}
                <button
                  type="button"
                  onClick={() => reloadLedgers()}
                  className="mt-2 underline"
                >
                  {isEn ? "Retry" : "Thử lại"}
                </button>
              </div>
            ) : sortedLedgers.length === 0 ? (
              <div className="p-8 sm:p-12 text-center text-sm text-[var(--text-muted)]">
                {isEn
                  ? "There are no tuition ledgers yet"
                  : "Chưa có sổ học phí nào được tạo"}{" "}
                {canWrite && (
                  <button
                    type="button"
                    disabled={configurationActionsDisabled}
                    onClick={() => {
                      setEditingLedger(null);
                      if (!storageReady || pending || deleteMutation.isPending)
                        return;
                      setViewMode("create");
                    }}
                    className="text-[var(--brand-text)] font-bold hover:underline inline-flex items-center gap-1 cursor-pointer ml-1"
                  >
                    <span>
                      + {isEn ? "Add new tuition ledger" : "Tạo sổ học phí mới"}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {sortedLedgers.map((ledger) => (
                  <div
                    key={ledger.id}
                    className="px-5 py-3.5 flex items-center justify-between hover:bg-[var(--bg-surface-hover)] transition-colors group relative"
                  >
                    <button
                      type="button"
                      disabled={!canWrite || configurationActionsDisabled}
                      onClick={() => {
                        if (
                          !storageReady ||
                          pending ||
                          deleteMutation.isPending
                        )
                          return;
                        setEditingLedger(ledger);
                        setViewMode("edit");
                      }}
                      className="cursor-pointer font-normal sm:font-medium text-sm text-[var(--text-primary)] hover:text-[var(--brand-text)] transition-colors flex items-center gap-3 text-left disabled:cursor-default"
                    >
                      <span>{ledger.name}</span>
                      {ledger.onlyAllowBookingsViaTuitionLedger && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                          {isEn ? "Exclusive booking" : "Chỉ đặt chỗ qua sổ"}
                        </span>
                      )}
                    </button>

                    {/* Right 3-dots action menu */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuId(
                            activeMenuId === ledger.id ? null : ledger.id,
                          );
                        }}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                        title={isEn ? "Actions" : "Thao tác"}
                      >
                        <DotsThreeVertical size={18} weight="bold" />
                      </button>

                      {activeMenuId === ledger.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 mt-1 w-48 bg-[var(--bg-surface)] rounded-xl shadow-lg border border-[var(--border-default)] py-1.5 z-30 text-xs font-medium"
                        >
                          {canWrite && (
                            <button
                              type="button"
                              disabled={configurationActionsDisabled}
                              onClick={() => {
                                setActiveMenuId(null);
                                if (
                                  !storageReady ||
                                  pending ||
                                  deleteMutation.isPending
                                )
                                  return;
                                setEditingLedger(ledger);
                                setViewMode("edit");
                              }}
                              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                            >
                              <PencilSimple size={15} />
                              <span>
                                {isEn
                                  ? "Edit tuition ledger"
                                  : "Chỉnh sửa sổ học phí"}
                              </span>
                            </button>
                          )}
                          {canReadRoster && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMenuId(null);
                                setSubTab("roster");
                              }}
                              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] text-left cursor-pointer"
                            >
                              <Users size={15} />
                              <span>
                                {isEn
                                  ? "View student roster"
                                  : "Xem sổ thu học viên"}
                              </span>
                            </button>
                          )}
                          {canWrite && (
                            <button
                              type="button"
                              disabled={
                                !storageReady ||
                                !!pending ||
                                deleteMutation.isPending
                              }
                              onClick={() => {
                                setActiveMenuId(null);
                                if (
                                  confirm(
                                    isEn
                                      ? "Archive this tuition ledger? Assigned classes must be removed first."
                                      : "Lưu trữ cấu hình học phí này? Cần gỡ các lớp đã gán trước.",
                                  )
                                ) {
                                  deleteMutation.mutate(ledger);
                                }
                              }}
                              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] text-left cursor-pointer"
                            >
                              <Trash size={15} />
                              <span>{isEn ? "Archive" : "Lưu trữ"}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {effectiveSubTab === "roster" && (
        <TuitionRosterView
          canCollect={canCollect}
          canSendReceipt={canSendReceipt}
          isEn={isEn}
        />
      )}
    </div>
  );
}
