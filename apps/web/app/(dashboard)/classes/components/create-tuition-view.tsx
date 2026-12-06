"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  tuitionConfigurationCreateSchema,
  tuitionConfigurationUpdateSchema,
  type TuitionConfiguration,
} from "@stuvin/finance/tuition-configuration-contract";
import {
  readPendingTuitionConfiguration,
  sendTuitionConfiguration,
  type PendingTuitionConfiguration,
} from "@/lib/tuition-configuration-client";
import {
  TuitionAssignmentPicker,
  type TuitionAssignedClass,
} from "./tuition-assignment-picker";
import { studioDeadlineCandidates } from "@/lib/studio-deadline";
import { AddDiscountModal, type DiscountRule } from "./add-discount-modal";

export interface TuitionLedgerData extends Omit<
  TuitionConfiguration,
  "installments" | "registrationFeePerChild" | "maxRegistrationFeePerParent"
> {
  id: string;
  configurationVersion: number;
  registrationFeePerChild: string | null;
  maxRegistrationFeePerParent: string | null;
  installments: Array<{
    mode: string | null;
    dueAt: string;
    amount: string | null;
    percentage: string | null;
  }>;
  classSchedules: TuitionAssignedClass[];
}
interface Props {
  initialData?: TuitionLedgerData | null | undefined;
  organizationId: string;
  viewerUserId: string;
  timezone: string;
  defaultCurrency: string;
  onBack: () => void;
  onSuccess: () => void;
  isEn?: boolean;
}
type Period = {
  local: string;
  dueAt: string;
  mode: string;
  amount: string;
  percentage: string;
  candidates: string[];
};
function localTime(instant: string, timezone: string) {
  const parts = new Map(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}T${parts.get("hour")}:${parts.get("minute")}`;
}
const inputClass =
  "w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:bg-[var(--bg-surface-muted)]";
export function CreateTuitionView({
  initialData,
  organizationId,
  viewerUserId,
  timezone,
  defaultCurrency,
  onBack,
  onSuccess,
  isEn = true,
}: Props) {
  const queryClient = useQueryClient();
  const text = (en: string, vi: string) => (isEn ? en : vi);
  const [name, setName] = useState(initialData?.name ?? "");
  const [description, setDescription] = useState(
    initialData?.description ?? "",
  );
  const [currency, setCurrency] = useState(
    initialData?.currency ?? defaultCurrency,
  );
  const [onlyAllow, setOnlyAllow] = useState(
    initialData?.onlyAllowBookingsViaTuitionLedger ?? false,
  );
  const [cap, setCap] = useState(initialData?.totalTuitionPriceCap ?? "");
  const [fee, setFee] = useState(
    initialData ? (initialData.registrationFeePerChild ?? "") : "0",
  );
  const [maxFee, setMaxFee] = useState(
    initialData ? (initialData.maxRegistrationFeePerParent ?? "") : "0",
  );
  const [timing, setTiming] = useState(
    initialData?.registrationFeeTiming ?? "AT_FIRST_INSTALLMENT",
  );
  const [interval, setInterval] = useState(
    String(initialData?.noRegistrationFeeIntervalDays ?? 0),
  );
  const [periods, setPeriods] = useState<Period[]>(
    () =>
      initialData?.installments.map((item) => ({
        local: localTime(item.dueAt, timezone),
        dueAt: item.dueAt,
        mode: item.mode ?? "",
        amount: item.amount ?? "",
        percentage: item.percentage ?? "",
        candidates: [],
      })) ?? [],
  );
  const [discounts, setDiscounts] = useState<DiscountRule[]>(
    () => initialData?.discounts ?? [],
  );
  const [discountEditor, setDiscountEditor] = useState<number | null>(null);
  const [assignedClasses, setAssignedClasses] = useState<
    TuitionAssignedClass[]
  >(() => initialData?.classSchedules ?? []);
  const assignedIds = assignedClasses.map((row) => row.id);
  const [pending, setPending] = useState<PendingTuitionConfiguration | null>(
    null,
  );
  const [storageError, setStorageError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      setPending(readPendingTuitionConfiguration(organizationId, viewerUserId));
      setReady(true);
    } catch {
      setStorageError(
        "Không thể đọc lần lưu đang chờ. Kiểm tra quyền lưu trữ của trình duyệt trước khi tiếp tục.",
      );
    }
  }, [organizationId, viewerUserId]);
  const mutation = useMutation({
    mutationFn: async () => {
      let command =
        pending ??
        readPendingTuitionConfiguration(organizationId, viewerUserId);
      if (!command) {
        if (!/^\d{1,5}$/.test(interval))
          throw new Error(
            text("Enter a whole number of days.", "Nhập số ngày nguyên."),
          );
        const configuration = {
          name,
          description: description.trim() || null,
          currency,
          onlyAllowBookingsViaTuitionLedger: onlyAllow,
          totalTuitionPriceCap: cap || null,
          registrationFeePerChild: fee,
          maxRegistrationFeePerParent: maxFee,
          registrationFeeTiming: timing,
          noRegistrationFeeIntervalDays: Number(interval),
          installments: periods.map((row) => ({
            mode: row.mode,
            dueAt: row.dueAt,
            amount: row.mode === "AMOUNT" ? row.amount : null,
            percentage: row.mode === "PERCENTAGE" ? row.percentage : null,
          })),
          discounts: discounts.map(
            ({ category, minValue, discountType, discountValue }) => ({
              category,
              minValue,
              discountType,
              discountValue,
            }),
          ),
        };
        const commandKey = crypto.randomUUID();
        const parsed = initialData
          ? tuitionConfigurationUpdateSchema.safeParse({
              commandKey,
              expectedVersion: initialData.configurationVersion,
              changes: configuration,
              ...(initialData.classSchedules
                .map((row) => row.id)
                .sort()
                .join("\0") !== [...assignedIds].sort().join("\0")
                ? { assignedClassScheduleIds: assignedIds }
                : {}),
            })
          : tuitionConfigurationCreateSchema.safeParse({
              commandKey,
              configuration,
              assignedClassScheduleIds: assignedIds,
            });
        if (!parsed.success)
          throw new Error(
            text(
              "Check the fields, choose an allocation mode, and provide increasing payment deadlines. Percentage installments must total 100.",
              "Kiểm tra các trường, chọn cách chia kỳ thu và thời hạn tăng dần. Tổng tỷ lệ các kỳ phải đúng 100%.",
            ),
          );
        command = {
          schemaVersion: 1,
          organizationId,
          viewerUserId,
          command: initialData
            ? {
                operation: "UPDATE",
                id: initialData.id,
                input: tuitionConfigurationUpdateSchema.parse(parsed.data),
              }
            : {
                operation: "CREATE",
                id: null,
                input: tuitionConfigurationCreateSchema.parse(parsed.data),
              },
        };
      }
      setPending(command);
      try {
        return await sendTuitionConfiguration(command);
      } finally {
        setPending(
          readPendingTuitionConfiguration(organizationId, viewerUserId),
        );
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tuition-ledgers"] }),
        queryClient.invalidateQueries({ queryKey: ["classes-tuition"] }),
      ]);
      onSuccess();
    },
  });
  const updatePeriod = (index: number, changes: Partial<Period>) =>
    setPeriods((previous) =>
      previous.map((row, i) => (i === index ? { ...row, ...changes } : row)),
    );
  return (
    <>
      <form
        className="mx-auto max-w-4xl space-y-6 pb-20"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !mutation.isPending) mutation.mutate();
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-4">
          <button
            type="button"
            onClick={onBack}
            className="font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            ← {text("Back", "Quay lại")}
          </button>
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            {initialData
              ? text("Edit tuition ledger", "Sửa cấu hình học phí")
              : text("Create a tuition", "Tạo cấu hình học phí")}
          </h2>
          <button
            type="submit"
            disabled={!ready || mutation.isPending}
            className="rounded-lg bg-indigo-600 px-5 py-2 font-semibold text-white disabled:opacity-50"
          >
            {mutation.isPending
              ? text("Saving…", "Đang lưu…")
              : pending
                ? text("Retry pending save", "Đối chiếu lần lưu đang chờ")
                : text("Save", "Lưu")}
          </button>
        </div>
        {pending ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] p-4 text-sm"
          >
            {text(
              "A save is awaiting confirmation. Retry this saved request before making further changes.",
              "Một lần lưu đang chờ xác nhận. Đối chiếu lần lưu này trước khi chỉnh sửa tiếp.",
            )}
          </div>
        ) : null}
        {storageError || mutation.isError ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] p-4 text-sm text-[var(--state-danger-text)]"
          >
            {storageError || mutation.error?.message}
          </div>
        ) : null}
        <fieldset
          disabled={!ready || pending !== null || mutation.isPending}
          className="space-y-6 disabled:opacity-70"
        >
          <section className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-5">
            <h3 className="font-bold">
              {text("Basic settings", "Cài đặt cơ bản")}
            </h3>
            <label className="block space-y-1">
              <span>{text("Tuition ledger name", "Tên cấu hình học phí")}</span>
              <input
                className={inputClass}
                value={name}
                maxLength={255}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            <label className="block space-y-1">
              <span>{text("Description", "Mô tả")}</span>
              <textarea
                className={inputClass}
                value={description}
                maxLength={10000}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span>{text("Currency (ISO code)", "Tiền tệ (mã ISO)")}</span>
                <input
                  className={inputClass}
                  value={currency}
                  pattern="[A-Z]{3}"
                  maxLength={3}
                  onChange={(event) =>
                    setCurrency(event.target.value.toUpperCase())
                  }
                  required
                />
              </label>
              <label className="block space-y-1">
                <span>
                  {text(
                    "Tuition price cap (blank: no cap)",
                    "Trần học phí (trống: không giới hạn)",
                  )}
                </span>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={cap}
                  onChange={(event) => setCap(event.target.value)}
                />
              </label>
            </div>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={onlyAllow}
                onChange={(event) => setOnlyAllow(event.target.checked)}
              />
              <span>
                {text(
                  "Only allow bookings through this tuition ledger",
                  "Chỉ cho phép đặt lớp qua cấu hình học phí này",
                )}
              </span>
            </label>
          </section>
          <section className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">
                {text("Installments", "Các kỳ thu")}
              </h3>
              <button
                type="button"
                disabled={periods.length >= 48}
                onClick={() =>
                  setPeriods((previous) => [
                    ...previous,
                    {
                      local: "",
                      dueAt: "",
                      mode: "",
                      amount: "",
                      percentage: "",
                      candidates: [],
                    },
                  ])
                }
                className="text-sm font-semibold text-[var(--brand-text)]"
              >
                + {text("Add installment", "Thêm kỳ thu")}
              </button>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">
              {text("Studio timezone", "Múi giờ studio")}: {timezone}.{" "}
              {text(
                "Choose the same allocation mode for all installments.",
                "Chọn cùng một cách chia cho tất cả kỳ thu.",
              )}
            </p>
            {periods.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                {text("No installment schedule.", "Chưa có lịch thu theo kỳ.")}
              </p>
            ) : null}
            {periods.map((row, index) => (
              <div
                key={index}
                className="grid gap-3 rounded-xl border border-[var(--border-default)] p-4 sm:grid-cols-2"
              >
                <label className="space-y-1">
                  <span>
                    {text("Payment deadline", "Thời hạn thanh toán")}{" "}
                    {index + 1}
                  </span>
                  <input
                    className={inputClass}
                    type="datetime-local"
                    value={row.local}
                    required
                    onChange={(event) => {
                      const local = event.target.value;
                      const candidates = studioDeadlineCandidates(
                        local,
                        timezone,
                      );
                      updatePeriod(index, {
                        local,
                        candidates,
                        dueAt: candidates.length === 1 ? candidates[0]! : "",
                      });
                    }}
                  />
                </label>
                <label className="space-y-1">
                  <span>
                    {text("Allocation mode", "Cách chia kỳ thu")} {index + 1}
                  </span>
                  <select
                    className={inputClass}
                    value={row.mode}
                    required
                    onChange={(event) =>
                      updatePeriod(index, { mode: event.target.value })
                    }
                  >
                    <option value="">
                      {text("Choose allocation", "Chọn cách chia")}
                    </option>
                    <option value="EQUAL">
                      {text("Equal shares", "Chia đều")}
                    </option>
                    <option value="AMOUNT">
                      {text("Fixed amounts", "Số tiền cố định")}
                    </option>
                    <option value="PERCENTAGE">
                      {text("Percentages", "Phần trăm")}
                    </option>
                  </select>
                </label>
                {row.candidates.length > 1 ? (
                  <label className="space-y-1">
                    <span>
                      {text(
                        "Repeated clock time: choose UTC instant",
                        "Giờ trùng do đổi giờ mùa: chọn thời điểm UTC",
                      )}
                    </span>
                    <select
                      className={inputClass}
                      value={row.dueAt}
                      required
                      onChange={(event) =>
                        updatePeriod(index, { dueAt: event.target.value })
                      }
                    >
                      <option value="">{text("Choose", "Chọn")}</option>
                      {row.candidates.map((instant) => (
                        <option key={instant} value={instant}>
                          {instant}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {row.local && !row.dueAt && row.candidates.length === 0 ? (
                  <p role="alert" className="text-sm text-[var(--state-danger-text)]">
                    {text(
                      "This local time does not exist. Choose another time.",
                      "Giờ địa phương này không tồn tại. Chọn thời gian khác.",
                    )}
                  </p>
                ) : null}
                {row.mode === "AMOUNT" ? (
                  <label className="space-y-1">
                    <span>
                      {text("Amount", "Số tiền")} ({currency})
                    </span>
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      value={row.amount}
                      required
                      onChange={(event) =>
                        updatePeriod(index, { amount: event.target.value })
                      }
                    />
                  </label>
                ) : null}
                {row.mode === "PERCENTAGE" ? (
                  <label className="space-y-1">
                    <span>{text("Percentage", "Tỷ lệ")} (%)</span>
                    <input
                      className={inputClass}
                      inputMode="decimal"
                      value={row.percentage}
                      required
                      onChange={(event) =>
                        updatePeriod(index, { percentage: event.target.value })
                      }
                    />
                  </label>
                ) : null}
                <button
                  type="button"
                  className="justify-self-start text-sm text-[var(--state-danger-text)]"
                  onClick={() =>
                    setPeriods((previous) =>
                      previous.filter((_, i) => i !== index),
                    )
                  }
                >
                  {text("Remove installment", "Bỏ kỳ thu")} {index + 1}
                </button>
              </div>
            ))}
          </section>
          <section className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{text("Discounts", "Ưu đãi")}</h3>
              <button
                type="button"
                disabled={discounts.length >= 50}
                onClick={() => setDiscountEditor(-1)}
                className="text-sm font-semibold text-[var(--brand-text)]"
              >
                + {text("Add discount", "Thêm ưu đãi")}
              </button>
            </div>
            {discounts.map((rule, index) => (
              <div
                key={index}
                className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-3 text-sm"
              >
                <span>
                  {
                    {
                      NUMBER_OF_CHILDREN: text("Children", "Số trẻ"),
                      NUMBER_OF_BOOKINGS: text("Bookings", "Số đặt chỗ"),
                      AVERAGE_HOURS_PER_WEEK: text(
                        "Hours per week",
                        "Giờ mỗi tuần",
                      ),
                    }[rule.category]
                  }{" "}
                  ≥ {rule.minValue}: {rule.discountValue}{" "}
                  {rule.discountType === "PERCENTAGE" ? "%" : currency}
                </span>
                <div className="flex gap-4">
                  <button
                    type="button"
                    onClick={() => setDiscountEditor(index)}
                    className="text-[var(--brand-text)]"
                  >
                    {text("Edit", "Sửa")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDiscounts((previous) =>
                        previous.filter((_, i) => i !== index),
                      )
                    }
                    className="text-[var(--state-danger-text)]"
                  >
                    {text("Remove", "Bỏ")}
                  </button>
                </div>
              </div>
            ))}
          </section>
          <section className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-5">
            <h3 className="font-bold">
              {text("Registration fees", "Phí đăng ký")}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1">
                <span>
                  {text("Fee per child", "Phí mỗi trẻ")} ({currency})
                </span>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={fee}
                  required
                  onChange={(event) => setFee(event.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span>
                  {text("Maximum fee per parent", "Phí tối đa mỗi phụ huynh")} (
                  {currency})
                </span>
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={maxFee}
                  required
                  onChange={(event) => setMaxFee(event.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span>{text("Fee timing", "Thời điểm thu phí")}</span>
                <select
                  className={inputClass}
                  value={timing}
                  onChange={(event) =>
                    setTiming(event.target.value as typeof timing)
                  }
                >
                  <option value="AT_FIRST_INSTALLMENT">
                    {text("First installment", "Kỳ thu đầu")}
                  </option>
                  <option value="AT_CHECKOUT">
                    {text("At checkout", "Khi thanh toán")}
                  </option>
                </select>
              </label>
              <label className="space-y-1">
                <span>
                  {text(
                    "Registration fee exemption interval (days)",
                    "Khoảng miễn phí đăng ký (ngày)",
                  )}
                </span>
                <input
                  className={inputClass}
                  inputMode="numeric"
                  value={interval}
                  required
                  onChange={(event) => setInterval(event.target.value)}
                />
              </label>
            </div>
          </section>
          <TuitionAssignmentPicker
            scope={{ organizationId, viewerUserId }}
            ledgerId={initialData?.id}
            value={assignedClasses}
            onChange={setAssignedClasses}
            isEn={isEn}
          />
        </fieldset>
      </form>
      {discountEditor !== null ? (
        <AddDiscountModal
          key={discountEditor}
          isOpen
          onClose={() => setDiscountEditor(null)}
          initialData={discountEditor >= 0 ? discounts[discountEditor] : null}
          currency={currency}
          isEn={isEn}
          onSubmit={(rule) => {
            setDiscounts((previous) =>
              discountEditor < 0
                ? [...previous, rule]
                : previous.map((row, index) =>
                    index === discountEditor ? rule : row,
                  ),
            );
            setDiscountEditor(null);
          }}
        />
      ) : null}
    </>
  );
}
