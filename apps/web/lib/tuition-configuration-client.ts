import { z } from "zod";
import { studioScopeHeaders } from "./studio-scope-contract";
import {
  canonicalConfigurationCommand,
  tuitionConfigurationCreateSchema,
  tuitionConfigurationUpdateSchema,
  tuitionConfigurationArchiveSchema,
  tuitionConfigurationAcknowledgementSchema,
} from "@stuvin/finance/tuition-configuration-contract";
import {
  TUITION_CONFIGURATION_MAX_BODY_BYTES,
  isDefinitiveTuitionConfigurationRejection,
} from "./tuition-configuration-transport-contract";

export const pendingTuitionConfigurationSchema = z
  .object({
    schemaVersion: z.literal(1),
    organizationId: z.string().min(1),
    viewerUserId: z.string().min(1),
    command: z.discriminatedUnion("operation", [
      z
        .object({
          operation: z.literal("CREATE"),
          id: z.null(),
          input: tuitionConfigurationCreateSchema,
        })
        .strict(),
      z
        .object({
          operation: z.literal("UPDATE"),
          id: z.string().min(1),
          input: tuitionConfigurationUpdateSchema,
        })
        .strict(),
      z
        .object({
          operation: z.literal("ARCHIVE"),
          id: z.string().min(1),
          input: tuitionConfigurationArchiveSchema,
        })
        .strict(),
    ]),
  })
  .strict();
export type PendingTuitionConfiguration = z.infer<
  typeof pendingTuitionConfigurationSchema
>;
export const tuitionConfigurationStorageKey = (
  organizationId: string,
  viewerUserId: string,
) => `tuition-configuration:v1:${organizationId}:${viewerUserId}`;
export function readPendingTuitionConfiguration(
  organizationId: string,
  viewerUserId: string,
) {
  const raw = localStorage.getItem(
    tuitionConfigurationStorageKey(organizationId, viewerUserId),
  );
  if (!raw) return null;
  const pending = pendingTuitionConfigurationSchema.parse(JSON.parse(raw));
  if (
    pending.organizationId !== organizationId ||
    pending.viewerUserId !== viewerUserId
  )
    throw new Error("Không thể xác minh lần lưu đang chờ.");
  return pending;
}
export async function configurationCommandHash(
  command: PendingTuitionConfiguration["command"],
) {
  const bytes = new TextEncoder().encode(
    canonicalConfigurationCommand(command),
  );
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}
export function verifyConfigurationAcknowledgement(
  raw: unknown,
  pending: PendingTuitionConfiguration,
  payloadHash: string,
) {
  const parsed = tuitionConfigurationAcknowledgementSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      "Chưa nhận được xác nhận hợp lệ. Gửi lại lần lưu đang chờ để đối chiếu.",
    );
  const result = parsed.data;
  const command = pending.command;
  const version =
    command.operation === "CREATE" ? 1 : command.input.expectedVersion + 1;
  if (
    result.commandKey !== command.input.commandKey ||
    result.operation !== command.operation ||
    result.configurationVersion !== version ||
    result.payloadHash !== payloadHash ||
    (command.id !== null && result.id !== command.id)
  )
    throw new Error(
      "Phản hồi chưa xác nhận đúng lần lưu. Gửi lại lần lưu đang chờ để đối chiếu.",
    );
  return result;
}
/** Persist before HTTP and reconcile the identical command after an unknown outcome. */
export async function sendTuitionConfiguration(
  pending: PendingTuitionConfiguration,
) {
  if (!navigator.locks)
    throw new Error(
      "Trình duyệt chưa hỗ trợ lưu an toàn. Vui lòng cập nhật trình duyệt.",
    );
  const parsed = pendingTuitionConfigurationSchema.parse(pending);
  const key = tuitionConfigurationStorageKey(
    parsed.organizationId,
    parsed.viewerUserId,
  );
  return navigator.locks.request(key, async () => {
    const previous = readPendingTuitionConfiguration(
      parsed.organizationId,
      parsed.viewerUserId,
    );
    if (
      previous &&
      canonicalConfigurationCommand(previous) !==
        canonicalConfigurationCommand(parsed)
    )
      throw new Error(
        "Có lần lưu khác đang chờ xác nhận. Đối chiếu lần lưu đó trước.",
      );
    const requestBody = JSON.stringify(parsed.command.input);
    if (
      !previous &&
      new TextEncoder().encode(requestBody).byteLength >
        TUITION_CONFIGURATION_MAX_BODY_BYTES
    )
      throw new Error(
        "Cấu hình vượt giới hạn cho phép. Rút ngắn nội dung hoặc giảm số lớp trước khi lưu.",
      );
    // Previously persisted requests must reach the API to establish their outcome.
    const serialized = JSON.stringify(parsed);
    localStorage.setItem(key, serialized);
    if (localStorage.getItem(key) !== serialized)
      throw new Error("Không thể giữ lại thông tin lần lưu trên trình duyệt.");
    const command = parsed.command;
    const payloadHash = await configurationCommandHash(command);
    const response = await fetch(
      command.id
        ? `/api/tuition-ledgers/${encodeURIComponent(command.id)}`
        : "/api/tuition-ledgers",
      {
        method:
          command.operation === "CREATE"
            ? "POST"
            : command.operation === "UPDATE"
              ? "PUT"
              : "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...studioScopeHeaders(parsed),
        },
        body: requestBody,
      },
    ).catch(() => {
      throw new Error(
        "Chưa nhận được phản hồi từ máy chủ. Vui lòng đối chiếu lần lưu đang chờ.",
      );
    });
    const result: unknown = await response.json().catch(() => {
      throw new Error(
        "Chưa đọc được xác nhận. Gửi lại lần lưu đang chờ để đối chiếu.",
      );
    });
    if (!response.ok) {
      const failure = z
        .object({
          error: z.string(),
          code: z.string().optional(),
          commandRejected: z.boolean().optional(),
        })
        .safeParse(result);
      if (
        failure.success &&
        failure.data.commandRejected &&
        isDefinitiveTuitionConfigurationRejection(
          failure.data.code,
          response.status,
        ) &&
        localStorage.getItem(key) === serialized
      )
        localStorage.removeItem(key);
      throw new Error(
        failure.success ? failure.data.error : "Chưa thể xác nhận kết quả lưu.",
      );
    }
    const acknowledgement = verifyConfigurationAcknowledgement(
      result,
      parsed,
      payloadHash,
    );
    if (localStorage.getItem(key) === serialized) localStorage.removeItem(key);
    return acknowledgement;
  });
}

const exactStoredDecimal = z.string().regex(/^-?\d+(\.\d{1,4})?$/);
export const tuitionConfigurationListSchema = z.object({
  organizationId: z.string().min(1),
  viewerUserId: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }),
  total: z.number().int().nonnegative(),
  data: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      description: z.string().nullable(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      onlyAllowBookingsViaTuitionLedger: z.boolean(),
      totalTuitionPriceCap: exactStoredDecimal.nullable(),
      registrationFeePerChild: exactStoredDecimal.nullable(),
      maxRegistrationFeePerParent: exactStoredDecimal.nullable(),
      registrationFeeTiming: z.enum(["AT_CHECKOUT", "AT_FIRST_INSTALLMENT"]),
      noRegistrationFeeIntervalDays: z.number().int(),
      configurationVersion: z.number().int().nonnegative(),
      status: z.string(),
      createdAt: z.string().datetime(),
      installments: z.array(
        z.object({
          mode: z.enum(["EQUAL", "AMOUNT", "PERCENTAGE"]).nullable(),
          dueAt: z.string().datetime(),
          amount: exactStoredDecimal.nullable(),
          percentage: exactStoredDecimal.nullable(),
        }),
      ),
      discounts: z.array(
        z.object({
          category: z.enum([
            "NUMBER_OF_CHILDREN",
            "NUMBER_OF_BOOKINGS",
            "AVERAGE_HOURS_PER_WEEK",
          ]),
          minValue: exactStoredDecimal,
          discountType: z.enum(["PERCENTAGE", "FIXED_VALUE"]),
          discountValue: exactStoredDecimal,
        }),
      ),
      classSchedules: z.array(
        z.object({
          id: z.string().min(1),
          name: z.string(),
          classType: z.string(),
          status: z.string(),
          deletedAt: z.string().datetime().nullable(),
        }),
      ),
      _count: z.object({
        classSchedules: z.number().int().nonnegative(),
        entries: z.number().int().nonnegative(),
      }),
    }),
  ),
});
