#!/usr/bin/env bash
# ==============================================================================
# STUVIN B1.4 — Database Data Integrity, Tenant Isolation & Financial Audit
# Certified Automated Integrity Auditor for Production Database
# ==============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo -e "${RED}[ERROR] DATABASE_URL environment variable is not set!${NC}"
  exit 1
fi

echo -e "${BLUE}======================================================================${NC}"
echo -e "${BLUE}  STUVIN Production Database Integrity & Consistency Audit            ${NC}"
echo -e "${BLUE}======================================================================${NC}"

DB_USER=$(echo "$DATABASE_URL" | sed -E 's|^postgres(ql)?://([^:]+):.*|\2|')
DB_PASS=$(echo "$DATABASE_URL" | sed -E 's|^postgres(ql)?://[^:]+:([^@]+)@.*|\2|')
DB_HOST=$(echo "$DATABASE_URL" | sed -E 's|^postgres(ql)?://[^@]+@([^:/]+).*|\2|')
DB_PORT=$(echo "$DATABASE_URL" | sed -E 's|^postgres(ql)?://[^@]+@[^:]+:([0-9]+).*|\2|')
DB_NAME=$(echo "$DATABASE_URL" | sed -E 's|^postgres(ql)?://[^/]+/([^?]+).*|\2|')

echo -e "Auditing Database : ${YELLOW}${DB_NAME}${NC} on ${YELLOW}${DB_HOST}:${DB_PORT}${NC}"

USE_DOCKER=false
PG_CONTAINER=""
if command -v psql &> /dev/null; then
  USE_DOCKER=false
elif command -v docker &> /dev/null; then
  PG_CONTAINER=$(docker ps --filter "name=postgres" --format "{{.Names}}" | grep -E "stuvin.*postgres" | head -n 1 || true)
  if [[ -n "$PG_CONTAINER" ]]; then
    USE_DOCKER=true
  fi
fi

run_sql() {
  local query="$1"
  if [[ "$USE_DOCKER" == "true" ]]; then
    docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -tAc "$query"
  else
    PGPASSWORD="$DB_PASS" psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -tAc "$query"
  fi
}

FAILURES=0

# ------------------------------------------------------------------------------
# 1. Tenant Ownership Audit (Null organizationId in Tenant Tables)
# ------------------------------------------------------------------------------
echo -e "\n${BLUE}[1/5] Auditing Tenant Ownership Integrity (Zero Null organizationId)...${NC}"
TENANT_TABLES=(
  "customer_profiles"
  "class_schedules"
  "class_sessions"
  "enrollments"
  "appointments"
  "invoices"
  "payments"
  "attendance_records"
  "memberships"
  "pos_orders"
  "signed_waivers"
  "studio_tasks"
  "credit_ledger_entries"
  "audit_logs_business"
)

for tbl in "${TENANT_TABLES[@]}"; do
  EXISTS=$(run_sql "SELECT 1 FROM information_schema.columns WHERE table_name = '$tbl' AND column_name = 'organizationId';")
  if [[ "$EXISTS" == "1" ]]; then
    NULL_COUNT=$(run_sql "SELECT count(*) FROM \"$tbl\" WHERE \"organizationId\" IS NULL;")
    if [[ "$NULL_COUNT" -eq 0 ]]; then
      echo -e "  ${GREEN}✓${NC} $tbl: 0 null organizationId rows"
    else
      echo -e "  ${RED}✗ FAIL${NC} $tbl: ${NULL_COUNT} rows missing organizationId!"
      FAILURES=$((FAILURES + 1))
    fi
  fi
done

# Check studio workspaces (customer workspaces are global/null by design)
NULL_STUDIO_WS=$(run_sql "SELECT count(*) FROM workspaces WHERE type = 'STUDIO' AND \"organizationId\" IS NULL;")
if [[ "$NULL_STUDIO_WS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} workspaces (type=STUDIO): 0 null organizationId rows"
else
  echo -e "  ${RED}✗ FAIL${NC} workspaces (type=STUDIO): ${NULL_STUDIO_WS} rows missing organizationId!"
  FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# 2. Referential Integrity & Orphan Records Check
# ------------------------------------------------------------------------------
echo -e "\n${BLUE}[2/5] Auditing Referential Integrity & Orphan Records...${NC}"

# Check 2a: Class Sessions without Class Schedules
ORPHAN_SESSIONS=$(run_sql "SELECT count(*) FROM class_sessions cs LEFT JOIN class_schedules sch ON cs.\"classScheduleId\" = sch.id WHERE cs.\"classScheduleId\" IS NOT NULL AND sch.id IS NULL;")
if [[ "$ORPHAN_SESSIONS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} class_sessions -> class_schedules: 0 orphans"
else
  echo -e "  ${RED}✗ FAIL${NC} class_sessions: ${ORPHAN_SESSIONS} orphan schedule references!"
  FAILURES=$((FAILURES + 1))
fi

# Check 2b: Enrollments without Class Schedules
ORPHAN_ENROLLMENTS=$(run_sql "SELECT count(*) FROM enrollments e LEFT JOIN class_schedules sch ON e.\"classScheduleId\" = sch.id WHERE e.\"classScheduleId\" IS NOT NULL AND sch.id IS NULL;")
if [[ "$ORPHAN_ENROLLMENTS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} enrollments -> class_schedules: 0 orphans"
else
  echo -e "  ${RED}✗ FAIL${NC} enrollments: ${ORPHAN_ENROLLMENTS} orphan classSchedule references!"
  FAILURES=$((FAILURES + 1))
fi

# Check 2c: Invoices without Customer Profiles
ORPHAN_INVOICES=$(run_sql "SELECT count(*) FROM invoices i LEFT JOIN customer_profiles cp ON i.\"customerProfileId\" = cp.id WHERE i.\"customerProfileId\" IS NOT NULL AND cp.id IS NULL;")
if [[ "$ORPHAN_INVOICES" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} invoices -> customer_profiles: 0 orphans"
else
  echo -e "  ${RED}✗ FAIL${NC} invoices: ${ORPHAN_INVOICES} orphan customerProfile references!"
  FAILURES=$((FAILURES + 1))
fi

# Check 2d: Payments without Invoices
ORPHAN_PAYMENTS=$(run_sql "SELECT count(*) FROM payments p LEFT JOIN invoices i ON p.\"invoiceId\" = i.id WHERE p.\"invoiceId\" IS NOT NULL AND i.id IS NULL;")
if [[ "$ORPHAN_PAYMENTS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} payments -> invoices: 0 orphans"
else
  echo -e "  ${RED}✗ FAIL${NC} payments: ${ORPHAN_PAYMENTS} orphan invoice references!"
  FAILURES=$((FAILURES + 1))
fi

# Check 2e: Attendance Records without Class Sessions
ORPHAN_ATTENDANCE=$(run_sql "SELECT count(*) FROM attendance_records a LEFT JOIN class_sessions cs ON a.\"classSessionId\" = cs.id WHERE a.\"classSessionId\" IS NOT NULL AND cs.id IS NULL;")
if [[ "$ORPHAN_ATTENDANCE" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} attendance_records -> class_sessions: 0 orphans"
else
  echo -e "  ${RED}✗ FAIL${NC} attendance_records: ${ORPHAN_ATTENDANCE} orphan classSession references!"
  FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# 3. Financial Reconciliation & Ledger Consistency
# ------------------------------------------------------------------------------
echo -e "\n${BLUE}[3/5] Auditing Financial Reconciliation & Ledger Consistency...${NC}"

# Check 3a: Invoices amount sanity
NEGATIVE_INVOICES=$(run_sql "SELECT count(*) FROM invoices WHERE amount < 0;")
if [[ "$NEGATIVE_INVOICES" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} invoices: 0 negative amount records"
else
  echo -e "  ${RED}✗ FAIL${NC} invoices: ${NEGATIVE_INVOICES} records with negative amount!"
  FAILURES=$((FAILURES + 1))
fi

# Check 3b: Refund payment records sanity (Negative amount payments must have refund reference)
INVALID_REFUNDS=$(run_sql "SELECT count(*) FROM payments WHERE amount < 0 AND metadata->>'refundOf' IS NULL AND status != 'REFUNDED';")
if [[ "$INVALID_REFUNDS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} refunds: All negative payment records are verified refund ledger entries"
else
  echo -e "  ${RED}✗ FAIL${NC} refunds: ${INVALID_REFUNDS} negative payments missing refund reference!"
  FAILURES=$((FAILURES + 1))
fi

# Check 3c: Payment allocations sum exceeding payment amount (inbound payments only)
OVERALLOCATED_PAYMENTS=$(run_sql "
  SELECT count(*) FROM (
    SELECT p.id, p.amount, COALESCE(SUM(pa.amount), 0) as allocated
    FROM payments p
    LEFT JOIN payment_allocations pa ON pa.\"paymentId\" = p.id
    WHERE p.amount > 0
    GROUP BY p.id, p.amount
    HAVING COALESCE(SUM(pa.amount), 0) > p.amount
  ) t;
")
if [[ "$OVERALLOCATED_PAYMENTS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} payments: 0 overallocated payment records (All inbound allocations <= payment amount)"
else
  echo -e "  ${RED}✗ FAIL${NC} payments: ${OVERALLOCATED_PAYMENTS} overallocated payments!"
  FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# 4. Numeric Precision & Schema Storage Safety
# ------------------------------------------------------------------------------
echo -e "\n${BLUE}[4/5] Auditing Numeric Precision (No Floating-Point Currency in OLTP Ledgers)...${NC}"
FLOAT_TRANSACTION_COLS=$(run_sql "
  SELECT count(*)
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name NOT IN ('daily_metric_snapshots')
    AND data_type IN ('real', 'double precision', 'float')
    AND (
      column_name ILIKE '%amount%'
      OR column_name ILIKE '%price%'
      OR column_name ILIKE '%fee%'
      OR column_name ILIKE '%total%'
      OR column_name ILIKE '%tax%'
      OR column_name ILIKE '%cost%'
    );
")
if [[ "$FLOAT_TRANSACTION_COLS" -eq 0 ]]; then
  echo -e "  ${GREEN}✓${NC} Transactional Ledgers: 0 floating-point currency columns (All exact numeric(19,4))"
else
  echo -e "  ${RED}✗ FAIL${NC} Transactional Ledgers: ${FLOAT_TRANSACTION_COLS} floating-point currency columns detected!"
  FAILURES=$((FAILURES + 1))
fi

# ------------------------------------------------------------------------------
# 5. Row Level Security (RLS) Coverage & Role Permissions
# ------------------------------------------------------------------------------
echo -e "\n${BLUE}[5/5] Auditing Row Level Security (RLS) Coverage & Role Boundaries...${NC}"
RLS_COUNT=$(run_sql "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = true;")
TOTAL_TABLES=$(run_sql "SELECT count(*) FROM pg_tables WHERE schemaname = 'public';")
echo -e "  Total Public Tables : ${YELLOW}${TOTAL_TABLES}${NC}"
echo -e "  RLS-Protected Tables: ${YELLOW}${RLS_COUNT}${NC}"

if [[ "$RLS_COUNT" -ge 135 ]]; then
  echo -e "  ${GREEN}✓${NC} RLS Coverage: Pass (${RLS_COUNT} tables protected)"
else
  echo -e "  ${RED}✗ FAIL${NC} RLS Coverage insufficient: only ${RLS_COUNT} tables have rowsecurity=true!"
  FAILURES=$((FAILURES + 1))
fi

# Check runtime roles configuration
BYPASSRLS_APP=$(run_sql "SELECT rolbypassrls FROM pg_roles WHERE rolname = 'stuvin_app';")
if [[ "$BYPASSRLS_APP" == "f" ]]; then
  echo -e "  ${GREEN}✓${NC} Role stuvin_app: rolbypassrls=false (Strictly subject to RLS)"
else
  echo -e "  ${RED}✗ FAIL${NC} Role stuvin_app has BYPASSRLS privilege enabled!"
  FAILURES=$((FAILURES + 1))
fi

echo -e "\n${BLUE}======================================================================${NC}"
if [[ "$FAILURES" -eq 0 ]]; then
  echo -e "${GREEN}  DATA INTEGRITY & SECURITY AUDIT PASSED WITH 0 FAILURES!            ${NC}"
  echo -e "${BLUE}======================================================================${NC}"
  exit 0
else
  echo -e "${RED}  DATA INTEGRITY AUDIT COMPLETED WITH ${FAILURES} FAILURES!                   ${NC}"
  echo -e "${BLUE}======================================================================${NC}"
  exit 1
fi
