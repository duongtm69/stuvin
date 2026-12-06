"use client";

import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { StudioScope } from "@/lib/studio-scope-contract";

const pageSchema = z.object({
  organizationId: z.string().min(1),
  viewerUserId: z.string().min(1),
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string(),
        classType: z.enum(["COURSE", "SEMESTER"]),
      }),
    )
    .max(25),
  nextCursor: z.string().min(1).nullable(),
});
export type TuitionAssignedClass = {
  id: string;
  name: string;
  classType: string;
  status?: string;
  deletedAt?: string | null;
};

export function TuitionAssignmentPicker({
  scope,
  ledgerId,
  value,
  onChange,
  isEn,
}: {
  scope: StudioScope;
  ledgerId: string | undefined;
  value: TuitionAssignedClass[];
  onChange: (value: TuitionAssignedClass[]) => void;
  isEn: boolean;
}) {
  const searchId = useId();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const text = (en: string, vi: string) => (isEn ? en : vi);
  const query = useQuery({
    queryKey: [
      "tuition-assignable-classes",
      scope.organizationId,
      scope.viewerUserId,
      ledgerId,
      search,
      cursor,
    ],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      if (ledgerId) params.set("ledgerId", ledgerId);
      if (search) params.set("search", search);
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(
        `/api/tuition-ledgers/assignable-classes?${params}`,
        { signal, cache: "no-store" },
      );
      if (!response.ok)
        throw new Error(
          text(
            "Unable to load courses and semesters. Check your access and reload.",
            "Không tải được khóa/kỳ học. Kiểm tra quyền truy cập và tải lại.",
          ),
        );
      const parsed = pageSchema.safeParse(await response.json());
      if (
        !parsed.success ||
        parsed.data.organizationId !== scope.organizationId ||
        parsed.data.viewerUserId !== scope.viewerUserId
      )
        throw new Error(
          text(
            "Your studio or session changed. Reload before selecting.",
            "Studio hoặc phiên đăng nhập đã thay đổi. Tải lại trước khi chọn.",
          ),
        );
      return parsed.data;
    },
    retry: false,
  });
  const toggle = (row: TuitionAssignedClass, checked: boolean) => {
    onChange(
      checked
        ? [...value.filter((item) => item.id !== row.id), row]
        : value.filter((item) => item.id !== row.id),
    );
  };
  return (
    <section
      className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-4 text-sm"
      aria-labelledby={`${searchId}-heading`}
    >
      <h3 id={`${searchId}-heading`} className="font-semibold">
        {text("Courses and semesters", "Khóa học và kỳ học")}
      </h3>
      <p className="text-[var(--text-secondary)]">
        {text(
          "Select up to 200 courses or semesters. Assignments are applied when you save.",
          "Chọn tối đa 200 khóa/kỳ học. Liên kết được áp dụng khi lưu.",
        )}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={searchId} className="min-w-0 flex-1">
          <span className="mb-1 block">
            {text("Search by name", "Tìm theo tên")}
          </span>
          <input
            id={searchId}
            value={draft}
            maxLength={100}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] px-3 py-2"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setSearch(draft.trim());
                setCursor(null);
              }
            }}
          />
        </label>
        <button
          type="button"
          className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] px-3 py-2"
          onClick={() => {
            setSearch(draft.trim());
            setCursor(null);
          }}
        >
          {text("Search", "Tìm kiếm")}
        </button>
      </div>
      <div aria-live="polite">
        {query.isPending ? (
          <p>
            {text("Loading courses and semesters…", "Đang tải khóa/kỳ học…")}
          </p>
        ) : query.isError ? (
          <div role="alert">
            <p>{query.error.message}</p>
            <button
              type="button"
              className="underline"
              onClick={() => {
                void query.refetch();
              }}
            >
              {text("Reload", "Tải lại")}
            </button>
          </div>
        ) : (
          <>
            {query.data.data.length ? (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {query.data.data.map((row) => (
                  <li key={row.id}>
                    <label className="flex items-start gap-2 py-2">
                      <input
                        type="checkbox"
                        checked={value.some((item) => item.id === row.id)}
                        disabled={
                          value.length >= 200 &&
                          !value.some((item) => item.id === row.id)
                        }
                        onChange={(event) => toggle(row, event.target.checked)}
                      />
                      <span>
                        {row.name}{" "}
                        <span className="text-[var(--text-muted)]">
                          ·{" "}
                          {row.classType === "COURSE"
                            ? text("Course", "Khóa học")
                            : text("Semester", "Kỳ học")}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {text(
                  "No available courses or semesters match this search.",
                  "Không có khóa/kỳ học khả dụng phù hợp.",
                )}
              </p>
            )}
            <div className="flex gap-3">
              {cursor ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => setCursor(null)}
                >
                  {text("First page", "Trang đầu")}
                </button>
              ) : null}
              {query.data.nextCursor ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => setCursor(query.data?.nextCursor ?? null)}
                >
                  {text("Next page", "Trang tiếp")}
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
      <h4 className="font-medium">
        {text("Selected", "Đã chọn")} ({value.length}/200)
      </h4>
      {value.length ? (
        <ul className="divide-y divide-[var(--border-subtle)]">
          {value.map((row) => (
            <li
              key={row.id}
              className="flex items-start justify-between gap-3 py-2"
            >
              <span className="min-w-0 break-words">
                {row.name}
                {row.deletedAt ||
                row.status === "CANCELLED" ||
                !["COURSE", "SEMESTER"].includes(row.classType) ? (
                  <span className="block text-[var(--state-warning-text)]">
                    {text(
                      "Legacy assignment — review this class before making changes.",
                      "Liên kết cũ — cần rà soát lớp này trước khi thay đổi.",
                    )}
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                className="shrink-0 underline"
                aria-label={text(`Remove ${row.name}`, `Gỡ ${row.name}`)}
                onClick={() => toggle(row, false)}
              >
                {text("Remove", "Gỡ")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {text("No courses or semesters selected.", "Chưa chọn khóa/kỳ học.")}
        </p>
      )}
    </section>
  );
}
