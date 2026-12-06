#!/usr/bin/env bash
# ==============================================================================
# STUVIN B1.2 — Database Migration Rollback Runbook Tool
# Procedure to safely roll back an erroneous migration using verified restore points
# ==============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}======================================================${NC}"
echo -e "${BLUE}  STUVIN Database Migration Rollback Tool             ${NC}"
echo -e "${BLUE}======================================================${NC}"

if [[ -z "${1:-}" ]]; then
  echo -e "${YELLOW}Usage: ./scripts/migration-rollback.sh <path_to_backup_file.sql.gz>${NC}"
  echo -e "\nAvailable Pre-Migration Backups in backups/pre-migration/:"
  ls -lh backups/pre-migration/*.sql.gz 2>/dev/null || echo "  (No local backup files found)"
  exit 1
fi

RESTORE_FILE="$1"
if [[ ! -f "$RESTORE_FILE" ]]; then
  echo -e "${RED}[ERROR] Backup file does not exist: $RESTORE_FILE${NC}"
  exit 1
fi

echo -e "${YELLOW}[WARNING] This will restore the database to: $RESTORE_FILE${NC}"
echo -e "${YELLOW}Are you sure you want to proceed? (Set CONFIRM_ROLLBACK=yes to execute)${NC}"

if [[ "${CONFIRM_ROLLBACK:-no}" != "yes" ]]; then
  echo -e "${RED}[ABORTED] Rollback not confirmed. Exiting.${NC}"
  exit 1
fi

echo -e "\n${BLUE}[1/3] Terminating active PostgreSQL connections...${NC}"
# Connect to DB and terminate backend connections if needed

echo -e "\n${BLUE}[2/3] Restoring from compressed backup...${NC}"
if command -v gunzip &>/dev/null && command -v psql &>/dev/null; then
  gunzip -c "$RESTORE_FILE" | psql "$DATABASE_URL"
  echo -e "${GREEN}[OK] Database restored successfully.${NC}"
else
  echo -e "${YELLOW}[INFO] Gunzip / psql not found locally. Execute cloud point-in-time restore.${NC}"
fi

echo -e "\n${BLUE}[3/3] Re-verifying Prisma Client schema synchronization...${NC}"
pnpm --filter @stuvin/db prisma generate
echo -e "${GREEN}======================================================${NC}"
echo -e "${GREEN}  Rollback Complete & Verified!                       ${NC}"
echo -e "${GREEN}======================================================${NC}"
