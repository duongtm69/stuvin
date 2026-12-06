"use client";

import React, { useState, useEffect, useId, useRef } from "react";
import { tuitionDiscountSchema } from "@stuvin/finance/tuition-configuration-contract";
import { X, Question } from "@phosphor-icons/react";

export interface DiscountRule {
  id?: string | null | undefined;
  category:
    | "NUMBER_OF_CHILDREN"
    | "NUMBER_OF_BOOKINGS"
    | "AVERAGE_HOURS_PER_WEEK";
  minValue: string;
  discountType: "PERCENTAGE" | "FIXED_VALUE";
  discountValue: string;
}

interface AddDiscountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (discount: DiscountRule) => void;
  initialData?: DiscountRule | null | undefined;
  currency: string;
  isEn?: boolean;
}

export function AddDiscountModal({
  isOpen,
  onClose,
  onSubmit,
  initialData,
  isEn = true,
  currency,
}: AddDiscountModalProps) {
  const [category, setCategory] = useState<DiscountRule["category"]>(
    initialData?.category || "NUMBER_OF_CHILDREN",
  );
  const [minValue, setMinValue] = useState<string>(
    initialData ? String(initialData.minValue) : "3",
  );
  const [discountType, setDiscountType] = useState<
    DiscountRule["discountType"]
  >(initialData?.discountType || "PERCENTAGE");
  const [discountValue, setDiscountValue] = useState<string>(
    initialData ? String(initialData.discountValue) : "20",
  );

  const [error, setError] = useState("");
  const titleId = useId();
  const minId = useId();
  const valueId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement;
    dialog.current?.querySelector<HTMLInputElement>("input")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = [
        ...(dialog.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled)",
        ) ?? []),
      ];
      const first = controls[0],
        last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, [isOpen]);
  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const parsed = tuitionDiscountSchema.safeParse({
      category,
      minValue,
      discountType,
      discountValue,
    });
    if (!parsed.success) {
      setError(
        isEn
          ? "Check the positive threshold and discount. Percentage discounts must be at most 100 with up to two decimal places."
          : "Kiểm tra ngưỡng và mức giảm dương. Giảm phần trăm tối đa 100, không quá hai chữ số thập phân.",
      );
      return;
    }
    setError("");
    onSubmit({ ...parsed.data, id: initialData?.id });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative max-h-[90dvh] overflow-y-auto w-full max-w-md rounded-2xl bg-[var(--bg-surface)] p-6 shadow-2xl border border-[var(--border-default)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)] mb-5">
          <h2 id={titleId} className="text-base font-bold text-[var(--text-primary)]">
            {initialData
              ? isEn
                ? "Edit discount"
                : "Chỉnh sửa ưu đãi"
              : isEn
                ? "Add a discount"
                : "Thêm quy tắc ưu đãi"}
          </h2>
          <button
            type="button"
            aria-label={
              isEn ? "Close discount editor" : "Đóng chỉnh sửa ưu đãi"
            }
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <p role="alert" className="text-sm text-[var(--state-danger-text)]">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Category selection */}
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
                {isEn ? "Category" : "Phân loại"}
              </label>
              <div className="flex flex-col rounded-xl border border-[var(--border-default)] divide-y divide-[var(--border-subtle)] overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setCategory("NUMBER_OF_CHILDREN")}
                  className={`py-2 px-3 text-left font-medium transition cursor-pointer ${
                    category === "NUMBER_OF_CHILDREN"
                      ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold"
                      : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isEn ? "Number of children" : "Số trẻ em (người thân)"}
                </button>
                <button
                  type="button"
                  onClick={() => setCategory("NUMBER_OF_BOOKINGS")}
                  className={`py-2 px-3 text-left font-medium transition cursor-pointer ${
                    category === "NUMBER_OF_BOOKINGS"
                      ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold"
                      : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isEn ? "Number of bookings" : "Số lượng đặt chỗ"}
                </button>
                <button
                  type="button"
                  onClick={() => setCategory("AVERAGE_HOURS_PER_WEEK")}
                  className={`py-2 px-3 text-left font-medium transition cursor-pointer ${
                    category === "AVERAGE_HOURS_PER_WEEK"
                      ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold"
                      : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isEn ? "Average hours per week" : "Số giờ trung bình / tuần"}
                </button>
              </div>
            </div>

            {/* Minimum value */}
            <div>
              <label
                htmlFor={minId}
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-2"
              >
                {isEn ? "Minimum value" : "Giá trị tối thiểu"}
              </label>
              <input
                type="text"
                inputMode="decimal"
                min="1"
                step="any"
                id={minId}
                value={minValue}
                onChange={(e) => setMinValue(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            {/* Discount type */}
            <div>
              <div className="flex items-center gap-1 mb-2">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isEn ? "Discount type" : "Loại giảm giá"}
                </label>
                <Question size={13} className="text-[var(--text-muted)]" />
              </div>
              <div className="grid grid-cols-2 rounded-xl border border-[var(--border-default)] overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setDiscountType("PERCENTAGE")}
                  className={`py-2 text-center font-medium transition cursor-pointer ${
                    discountType === "PERCENTAGE"
                      ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold border-r border-[var(--brand-primary)]/25"
                      : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] border-r border-[var(--border-default)]"
                  }`}
                >
                  {isEn ? "Percentage" : "Phần trăm"}
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountType("FIXED_VALUE")}
                  className={`py-2 text-center font-medium transition cursor-pointer ${
                    discountType === "FIXED_VALUE"
                      ? "bg-[var(--brand-surface)] text-[var(--brand-text)] font-bold"
                      : "hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isEn ? "Fixed value" : "Số tiền cố định"}
                </button>
              </div>
            </div>

            {/* Discount value */}
            <div>
              <label
                htmlFor={valueId}
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-2"
              >
                {isEn ? "Discount value" : "Mức giảm"}
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  id={valueId}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="w-full px-3 py-2 pr-8 text-xs rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600"
                  required
                />
                <span className="absolute right-3 top-2 text-xs font-bold text-[var(--text-muted)] pointer-events-none">
                  {discountType === "PERCENTAGE" ? "%" : currency}
                </span>
              </div>
            </div>
          </div>

          {/* Footer buttons */}
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
            >
              {isEn ? "Cancel" : "Hủy"}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition cursor-pointer"
            >
              {isEn ? "Submit" : "Xác nhận"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
