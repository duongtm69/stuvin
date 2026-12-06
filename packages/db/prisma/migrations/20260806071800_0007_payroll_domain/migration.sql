-- Migration: 0007_payroll_domain
-- Tạo 4 bảng: teacher_pay_configs, payroll_periods, payroll_records, payroll_components
-- Tạo 2 enums: PayrollPeriodStatus, PayrollComponentType

-- Enums
CREATE TYPE "PayrollPeriodStatus" AS ENUM ('DRAFT', 'PROCESSING', 'PROCESSED', 'LOCKED');
CREATE TYPE "PayrollComponentType" AS ENUM ('BASE_SALARY', 'PER_SESSION', 'ALLOWANCE');

-- TeacherPayConfig: versioned rate config cho từng giáo viên
CREATE TABLE "teacher_pay_configs" (
    "id"             TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "teacherId"      TEXT NOT NULL,
    "baseSalary"     DECIMAL(12,2),
    "ratePerSession" DECIMAL(12,2),
    "currency"       TEXT NOT NULL DEFAULT 'VND',
    "effectiveFrom"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo"    TIMESTAMP(3),
    "note"           TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teacher_pay_configs_pkey" PRIMARY KEY ("id")
);

-- PayrollPeriod: một kỳ lương (tháng cố định)
CREATE TABLE "payroll_periods" (
    "id"             TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "period"         TEXT NOT NULL,   -- "2026-08" format
    "status"         "PayrollPeriodStatus" NOT NULL DEFAULT 'DRAFT',
    "processedBy"    TEXT,
    "processedAt"    TIMESTAMP(3),
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);

-- PayrollRecord: kết quả lương 1 giáo viên / 1 kỳ
CREATE TABLE "payroll_records" (
    "id"             TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "periodId"       TEXT NOT NULL,
    "teacherId"      TEXT NOT NULL,
    "totalAmount"    DECIMAL(12,2) NOT NULL,
    "currency"       TEXT NOT NULL DEFAULT 'VND',
    "calculatedAt"   TIMESTAMP(3),
    "calculatedBy"   TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_records_pkey" PRIMARY KEY ("id")
);

-- PayrollComponent: từng dòng lương trong 1 record (snapshot tại lúc tính)
CREATE TABLE "payroll_components" (
    "id"             TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recordId"       TEXT NOT NULL,
    "type"           "PayrollComponentType" NOT NULL,
    "amount"         DECIMAL(12,2) NOT NULL,
    "sessionCount"   INTEGER,
    "ratePerSession" DECIMAL(12,2),
    "description"    TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_components_pkey" PRIMARY KEY ("id")
);

-- Unique constraints (idempotency guards)
CREATE UNIQUE INDEX "teacher_pay_configs_organizationId_teacherId_effectiveFrom_key"
    ON "teacher_pay_configs"("organizationId", "teacherId", "effectiveFrom");

CREATE UNIQUE INDEX "payroll_periods_organizationId_period_key"
    ON "payroll_periods"("organizationId", "period");

CREATE UNIQUE INDEX "payroll_records_organizationId_periodId_teacherId_key"
    ON "payroll_records"("organizationId", "periodId", "teacherId");

-- Indexes
CREATE INDEX "teacher_pay_configs_organizationId_idx" ON "teacher_pay_configs"("organizationId");
CREATE INDEX "teacher_pay_configs_teacherId_idx"      ON "teacher_pay_configs"("teacherId");
CREATE INDEX "payroll_periods_organizationId_idx"     ON "payroll_periods"("organizationId");
CREATE INDEX "payroll_records_organizationId_idx"     ON "payroll_records"("organizationId");
CREATE INDEX "payroll_records_periodId_idx"           ON "payroll_records"("periodId");
CREATE INDEX "payroll_components_organizationId_idx"  ON "payroll_components"("organizationId");
CREATE INDEX "payroll_components_recordId_idx"        ON "payroll_components"("recordId");

-- Foreign keys
ALTER TABLE "payroll_records"    ADD CONSTRAINT "payroll_records_periodId_fkey"
    FOREIGN KEY ("periodId") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll_components" ADD CONSTRAINT "payroll_components_recordId_fkey"
    FOREIGN KEY ("recordId") REFERENCES "payroll_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
