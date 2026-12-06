import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@stuvin/db";
import { getCurrencyDecimals } from "./money.ts";
import {
  canonicalConfigurationCommand,
  tuitionConfigurationSchema,
  tuitionAssignableClassesQuerySchema,
  tuitionConfigurationCreateSchema,
  tuitionConfigurationUpdateSchema,
  tuitionConfigurationArchiveSchema,
  type TuitionConfiguration,
} from "./tuition-configuration-contract.ts";

export class TuitionConfigurationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const reject = (code: string, message: string, status = 409): never => {
  throw new TuitionConfigurationError(code, status, message);
};
const digest = (value: unknown) =>
  createHash("sha256")
    .update(canonicalConfigurationCommand(value))
    .digest("hex");
const include = {
  installments: { orderBy: [{ installmentNumber: "asc" }, { id: "asc" }] },
  discounts: true,
  classSchedules: {
    select: {
      id: true,
      name: true,
      classType: true,
      status: true,
      deletedAt: true,
    },
  },
  _count: { select: { entries: true } },
} satisfies Prisma.TuitionLedgerInclude;
type Ledger = Prisma.TuitionLedgerGetPayload<{ include: typeof include }>;
type Revision = Prisma.TuitionConfigurationRevisionGetPayload<
  Record<string, never>
>;
type Tx = Prisma.TransactionClient;
type Authorize = (tx: Tx) => Promise<void>;
type Operation = "CREATE" | "UPDATE" | "ARCHIVE";
const transactionOptions = { maxWait: 15000, timeout: 45000 } as const;

function configurationOf(row: Ledger) {
  return {
    name: row.name,
    description: row.description,
    currency: row.currency,
    onlyAllowBookingsViaTuitionLedger: row.onlyAllowBookingsViaTuitionLedger,
    totalTuitionPriceCap: row.totalTuitionPriceCap?.toFixed(4) ?? null,
    registrationFeePerChild: row.registrationFeePerChild?.toFixed(4) ?? null,
    maxRegistrationFeePerParent:
      row.maxRegistrationFeePerParent?.toFixed(4) ?? null,
    registrationFeeTiming: row.registrationFeeTiming,
    noRegistrationFeeIntervalDays: row.noRegistrationFeeIntervalDays,
    installments: row.installments.map((item) => ({
      mode: item.allocationMode,
      dueAt: item.dueAt.toISOString(),
      amount: item.amount?.toFixed(4) ?? null,
      percentage: item.percentage?.toFixed(2) ?? null,
    })),
    discounts: row.discounts
      .map((item) => ({
        category: item.category,
        minValue: item.minValue.toFixed(2),
        discountType: item.discountType,
        discountValue: item.discountValue.toFixed(4),
      }))
      .sort((a, b) =>
        a.category < b.category
          ? -1
          : a.category > b.category
            ? 1
            : new Prisma.Decimal(a.minValue).cmp(b.minValue) ||
              (a.discountType < b.discountType
                ? -1
                : a.discountType > b.discountType
                  ? 1
                  : new Prisma.Decimal(a.discountValue).cmp(b.discountValue)),
      ),
  };
}
function normalize(value: unknown): TuitionConfiguration {
  const parsed = tuitionConfigurationSchema.safeParse(value);
  if (!parsed.success)
    return reject(
      "TUITION_CONFIGURATION_INVALID",
      "Kiểm tra lại tên, tiền tệ, mức phí, lịch thu và quy tắc ưu đãi.",
      400,
    );
  const input = parsed.data;
  const money = (value: string) => {
    const amount = new Prisma.Decimal(value);
    if (amount.decimalPlaces() > getCurrencyDecimals(input.currency))
      return reject(
        "TUITION_CURRENCY_PRECISION",
        "Số tiền vượt độ chính xác của tiền tệ đã chọn.",
        400,
      );
    return amount.toFixed(4);
  };
  return {
    ...input,
    totalTuitionPriceCap:
      input.totalTuitionPriceCap === null
        ? null
        : money(input.totalTuitionPriceCap),
    registrationFeePerChild: money(input.registrationFeePerChild),
    maxRegistrationFeePerParent: money(input.maxRegistrationFeePerParent),
    installments: input.installments.map((item) => ({
      ...item,
      amount: item.amount === null ? null : money(item.amount),
      percentage:
        item.percentage === null
          ? null
          : new Prisma.Decimal(item.percentage).toFixed(2),
    })),
    discounts: input.discounts
      .map((item) => ({
        ...item,
        minValue: new Prisma.Decimal(item.minValue).toFixed(2),
        discountValue:
          item.discountType === "FIXED_VALUE"
            ? money(item.discountValue)
            : new Prisma.Decimal(item.discountValue).toFixed(4),
      }))
      .sort((a, b) =>
        a.category < b.category
          ? -1
          : a.category > b.category
            ? 1
            : new Prisma.Decimal(a.minValue).cmp(b.minValue) ||
              (a.discountType < b.discountType
                ? -1
                : a.discountType > b.discountType
                  ? 1
                  : new Prisma.Decimal(a.discountValue).cmp(b.discountValue)),
      ),
  };
}
const acknowledgement = (row: Revision, replayed: boolean) => ({
  success: true as const,
  id: row.tuitionLedgerId,
  revisionId: row.id,
  operation: row.operation as Operation,
  commandKey: row.commandKey,
  configurationVersion: row.version,
  payloadHash: row.payloadHash,
  replayed,
});
function headerOf(configuration: TuitionConfiguration) {
  return {
    name: configuration.name,
    description: configuration.description,
    currency: configuration.currency,
    onlyAllowBookingsViaTuitionLedger:
      configuration.onlyAllowBookingsViaTuitionLedger,
    totalTuitionPriceCap: configuration.totalTuitionPriceCap,
    registrationFeePerChild: configuration.registrationFeePerChild,
    maxRegistrationFeePerParent: configuration.maxRegistrationFeePerParent,
    registrationFeeTiming: configuration.registrationFeeTiming,
    noRegistrationFeeIntervalDays: configuration.noRegistrationFeeIntervalDays,
  };
}

/** Configuration commands never create customer invoices, plans, allocations or money. */
export class TuitionConfigurationService {
  constructor(
    private readonly db: PrismaClient,
    private readonly authorize: Authorize,
  ) {}

  private async context(tx: Tx, organizationId: string, actorId: string) {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id',${organizationId},true)`;
    await tx.$queryRaw`SELECT id FROM organizations WHERE id=${organizationId} FOR SHARE`;
    const users = await tx.$queryRaw<
      { id: string; disabledAt: Date | null }[]
    >`SELECT id,"disabledAt" FROM users WHERE id=${actorId} FOR SHARE`;
    if (!users[0] || users[0].disabledAt)
      reject(
        "TUITION_ACTOR_UNAVAILABLE",
        "Tài khoản không còn được phép thay đổi cấu hình.",
        403,
      );
    await tx.$queryRaw`SELECT id FROM memberships WHERE "organizationId"=${organizationId} AND "userId"=${actorId} FOR SHARE`;
    await this.authorize(tx);
  }
  async list(organizationId: string, actorId: string) {
    return this.db.$transaction(async (tx) => {
      await this.context(tx, organizationId, actorId);
      const [organization, rows] = await Promise.all([
        tx.organization.findUniqueOrThrow({
          where: { id: organizationId },
          select: { timezone: true, currency: true },
        }),
        tx.tuitionLedger.findMany({
          where: { organizationId, deletedAt: null },
          include,
          orderBy: [{ name: "asc" }, { id: "asc" }],
        }),
      ]);
      return {
        ...organization,
        organizationId,
        viewerUserId: actorId,
        data: rows.map((row) => ({
          id: row.id,
          ...configurationOf(row),
          status: row.status,
          configurationVersion: row.configurationVersion,
          createdAt: row.createdAt.toISOString(),
          classSchedules: row.classSchedules,
          _count: {
            classSchedules: row.classSchedules.length,
            entries: row._count.entries,
          },
        })),
        total: rows.length,
      };
    }, transactionOptions);
  }
  async assignableClasses(
    organizationId: string,
    actorId: string,
    raw: unknown,
  ) {
    const query = tuitionAssignableClassesQuerySchema.parse(raw);
    return this.db.$transaction(async (tx) => {
      await this.context(tx, organizationId, actorId);
      if (
        query.ledgerId &&
        !(await tx.tuitionLedger.findFirst({
          where: { id: query.ledgerId, organizationId, deletedAt: null },
          select: { id: true },
        }))
      )
        return reject(
          "TUITION_CONFIGURATION_NOT_FOUND",
          "Không tìm thấy cấu hình học phí.",
          404,
        );
      const rows = await tx.classSchedule.findMany({
        where: {
          organizationId,
          deletedAt: null,
          status: { not: "CANCELLED" },
          classType: { in: ["COURSE", "SEMESTER"] },
          OR: [
            { tuitionLedgerId: null },
            ...(query.ledgerId ? [{ tuitionLedgerId: query.ledgerId }] : []),
          ],
          ...(query.search
            ? { name: { contains: query.search, mode: "insensitive" as const } }
            : {}),
          ...(query.cursor ? { id: { gt: query.cursor } } : {}),
        },
        orderBy: { id: "asc" },
        take: 26,
        select: { id: true, name: true, classType: true },
      });
      const data = rows.slice(0, 25);
      return {
        organizationId,
        viewerUserId: actorId,
        data,
        nextCursor: rows.length > 25 ? data[data.length - 1]!.id : null,
      };
    }, transactionOptions);
  }
  async get(organizationId: string, actorId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.context(tx, organizationId, actorId);
      const row = await tx.tuitionLedger.findFirst({
        where: { id, organizationId, deletedAt: null },
        include,
      });
      if (!row)
        return reject(
          "TUITION_CONFIGURATION_NOT_FOUND",
          "Không tìm thấy cấu hình học phí.",
          404,
        );
      return {
        id: row.id,
        ...configurationOf(row),
        configurationVersion: row.configurationVersion,
        classSchedules: row.classSchedules,
        _count: {
          classSchedules: row.classSchedules.length,
          entries: row._count.entries,
        },
      };
    }, transactionOptions);
  }
  async create(org: string, actor: string, raw: unknown) {
    return this.write(
      org,
      actor,
      "CREATE",
      null,
      tuitionConfigurationCreateSchema.parse(raw),
    );
  }
  async update(org: string, actor: string, id: string, raw: unknown) {
    return this.write(
      org,
      actor,
      "UPDATE",
      id,
      tuitionConfigurationUpdateSchema.parse(raw),
    );
  }
  async archive(org: string, actor: string, id: string, raw: unknown) {
    return this.write(
      org,
      actor,
      "ARCHIVE",
      id,
      tuitionConfigurationArchiveSchema.parse(raw),
    );
  }

  private async write(
    org: string,
    actor: string,
    operation: Operation,
    id: string | null,
    input:
      | ReturnType<typeof tuitionConfigurationCreateSchema.parse>
      | ReturnType<typeof tuitionConfigurationUpdateSchema.parse>
      | ReturnType<typeof tuitionConfigurationArchiveSchema.parse>,
  ) {
    const payloadHash = digest({ operation, id, input });
    const intentHash = digest([org, actor, payloadHash]);
    try {
      return await this.db.$transaction(async (tx) => {
        await this.context(tx, org, actor);
        const key = `tuition-configuration:${digest([org, input.commandKey])}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`;
        const replay = await tx.tuitionConfigurationRevision.findFirst({
          where: { organizationId: org, commandKey: input.commandKey },
        });
        if (replay) {
          if (replay.intentHash !== intentHash)
            return reject(
              "TUITION_COMMAND_CONFLICT",
              "Mã lưu đã được dùng cho nội dung hoặc người thực hiện khác.",
            );
          return acknowledgement(replay, true);
        }
        let existing: Ledger | null = null;
        if (id) {
          await tx.$queryRaw`SELECT id FROM tuition_ledgers WHERE id=${id} AND "organizationId"=${org} FOR UPDATE`;
          existing = await tx.tuitionLedger.findFirst({
            where: { id, organizationId: org, deletedAt: null },
            include,
          });
          if (!existing)
            return reject(
              "TUITION_CONFIGURATION_NOT_FOUND",
              "Không tìm thấy cấu hình học phí.",
              404,
            );
          if (
            !("expectedVersion" in input) ||
            existing.configurationVersion !== input.expectedVersion
          )
            return reject(
              "TUITION_CONFIGURATION_CHANGED",
              "Cấu hình đã thay đổi. Tải lại và đối chiếu trước khi lưu.",
            );
          await tx.$queryRaw`SELECT id FROM tuition_ledger_installments WHERE "tuitionLedgerId"=${id} AND "organizationId"=${org} ORDER BY id FOR UPDATE`;
          await tx.$queryRaw`SELECT id FROM tuition_ledger_discounts WHERE "tuitionLedgerId"=${id} AND "organizationId"=${org} ORDER BY id FOR UPDATE`;
        }
        const changes = "changes" in input ? input.changes : null;
        const original = existing ? configurationOf(existing) : null;
        const configuration =
          operation === "ARCHIVE"
            ? null
            : normalize(
                "configuration" in input
                  ? input.configuration
                  : { ...original, ...changes },
              );
        const header = configuration ? headerOf(configuration) : null;
        const installments = configuration?.installments ?? [];
        const discounts = configuration?.discounts ?? [];
        const version = (existing?.configurationVersion ?? 0) + 1;
        if (operation === "ARCHIVE" && existing!.classSchedules.length)
          return reject(
            "TUITION_CLASSES_STILL_ASSIGNED",
            "Gỡ các lớp khỏi cấu hình trước khi lưu trữ; các thỏa thuận đã chốt vẫn được giữ.",
          );
        const ledger = existing
          ? await tx.tuitionLedger.update({
              where: { id: existing.id },
              data: {
                ...(header ?? {}),
                configurationVersion: version,
                ...(operation === "ARCHIVE"
                  ? {
                      deletedAt: new Date(),
                      deletedBy: actor,
                      status: "ARCHIVED",
                    }
                  : {}),
              },
            })
          : await tx.tuitionLedger.create({
              data: {
                ...header!,
                organizationId: org,
                configurationVersion: version,
              },
            });
        if (!existing || changes?.installments !== undefined) {
          await tx.tuitionLedgerInstallment.deleteMany({
            where: { organizationId: org, tuitionLedgerId: ledger.id },
          });
          if (installments.length)
            await tx.tuitionLedgerInstallment.createMany({
              data: installments.map((item, index) => ({
                organizationId: org,
                tuitionLedgerId: ledger.id,
                installmentNumber: index + 1,
                dueAt: new Date(item.dueAt),
                amount: item.amount,
                percentage: item.percentage,
                allocationMode: item.mode,
              })),
            });
        }
        if (!existing || changes?.discounts !== undefined) {
          await tx.tuitionLedgerDiscount.deleteMany({
            where: { organizationId: org, tuitionLedgerId: ledger.id },
          });
          if (discounts.length)
            await tx.tuitionLedgerDiscount.createMany({
              data: discounts.map((item) => ({
                ...item,
                organizationId: org,
                tuitionLedgerId: ledger.id,
              })),
            });
        }
        const selectedIds =
          "assignedClassScheduleIds" in input
            ? input.assignedClassScheduleIds
            : undefined;
        if (selectedIds !== undefined) {
          const lockIds = [
            ...new Set([
              ...selectedIds,
              ...(existing?.classSchedules.map((row) => row.id) ?? []),
            ]),
          ].sort();
          const schedules = lockIds.length
            ? await tx.$queryRaw<
                {
                  id: string;
                  tuitionLedgerId: string | null;
                  classType: string;
                  deletedAt: Date | null;
                  status: string;
                }[]
              >`
            SELECT id,"tuitionLedgerId","classType","deletedAt",status FROM class_schedules WHERE "organizationId"=${org} AND id IN (${Prisma.join(lockIds)}) ORDER BY id FOR UPDATE`
            : [];
          for (const selected of selectedIds) {
            const row = schedules.find((row) => row.id === selected);
            if (
              !row ||
              (row.tuitionLedgerId !== ledger.id &&
                (row.deletedAt || row.status === "CANCELLED"))
            )
              return reject(
                "TUITION_CLASS_UNAVAILABLE",
                "Một lớp không còn hợp lệ trong studio.",
              );
            if (
              !["COURSE", "SEMESTER"].includes(row.classType) &&
              row.tuitionLedgerId !== ledger.id
            )
              return reject(
                "TUITION_CLASS_KIND_UNSUPPORTED",
                "Chỉ có thể gán mới khóa học (Course) hoặc kỳ học (Semester).",
              );
            if (row.tuitionLedgerId && row.tuitionLedgerId !== ledger.id)
              return reject(
                "TUITION_CLASS_ALREADY_ASSIGNED",
                "Một lớp đang thuộc cấu hình học phí khác.",
              );
          }
          await tx.classSchedule.updateMany({
            where: {
              organizationId: org,
              tuitionLedgerId: ledger.id,
              id: { notIn: selectedIds },
            },
            data: { tuitionLedgerId: null },
          });
          if (selectedIds.length)
            await tx.classSchedule.updateMany({
              where: { organizationId: org, id: { in: selectedIds } },
              data: { tuitionLedgerId: ledger.id },
            });
        }
        const row = await tx.tuitionLedger.findUniqueOrThrow({
          where: { id: ledger.id },
          include,
        });
        const snapshot = {
          schemaVersion: 1,
          organizationId: org,
          tuitionLedgerId: ledger.id,
          configurationVersion: version,
          state: operation === "ARCHIVE" ? "ARCHIVED" : "ACTIVE",
          configuration: configurationOf(row),
          assignedClassScheduleIds: row.classSchedules
            .map((item) => item.id)
            .sort(),
        };
        const revision = await tx.tuitionConfigurationRevision.create({
          data: {
            organizationId: org,
            tuitionLedgerId: ledger.id,
            version,
            expectedVersion: version - 1,
            operation,
            commandKey: input.commandKey,
            payloadHash,
            intentHash,
            recordedByUserId: actor,
            snapshot,
          },
        });
        await tx.auditLogBusiness.create({
          data: {
            organizationId: org,
            actorId: actor,
            entity: "TuitionLedger",
            entityId: ledger.id,
            action: `TUITION_CONFIGURATION_${operation}`,
            metadata: {
              revisionId: revision.id,
              configurationVersion: version,
              payloadHash,
              intentHash,
            },
          },
        });
        await tx.outboxEvent.create({
          data: {
            organizationId: org,
            eventType: "billing.tuition_configuration_recorded",
            aggregateType: "TUITION_LEDGER",
            aggregateId: ledger.id,
            idempotencyKey: key,
            status: "PENDING",
            payload: {
              revisionId: revision.id,
              configurationVersion: version,
              operation,
            },
          },
        });
        return acknowledgement(revision, false);
      }, transactionOptions);
    } catch (caught) {
      if (
        caught instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(caught.code)
      )
        return reject(
          "TUITION_CONCURRENT_CHANGE",
          "Có thay đổi đồng thời. Đối chiếu lại cùng mã lưu.",
        );
      throw caught;
    }
  }
}
