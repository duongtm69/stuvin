#!/usr/bin/env bash
# ==============================================================================
# STUVIN Production Preflight Verification Script
# Validates host resources, Docker daemon, port binding, env secrets, and SSL certs
# ==============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

ERRORS=0
WARNINGS=0

echo -e "${BLUE}======================================================================${NC}"
echo -e "${BLUE}  STUVIN Production Release Gate — Preflight Host & Config Auditor    ${NC}"
echo -e "${BLUE}======================================================================${NC}"

# 1. Dependency CLI Verification
echo -e "\n${BLUE}[1/8] Verifying essential command-line tools...${NC}"
REQUIRED_TOOLS=("docker" "curl" "awk" "grep" "openssl" "gzip")
for tool in "${REQUIRED_TOOLS[@]}"; do
  if command -v "$tool" &>/dev/null; then
    echo -e "  ${GREEN}✓${NC} Tool '$tool' is installed: $(command -v "$tool")"
  else
    echo -e "  ${RED}✗ [FAIL]${NC} Required tool '$tool' is missing!"
    ERRORS=$((ERRORS + 1))
  fi
done

# 2. Docker Daemon Readiness
echo -e "\n${BLUE}[2/8] Checking Docker daemon status...${NC}"
if docker info &>/dev/null; then
  DOCKER_VERSION=$(docker version --format '{{.Server.Version}}' 2>/dev/null || echo "unknown")
  echo -e "  ${GREEN}✓${NC} Docker daemon is running (version: ${DOCKER_VERSION})"
else
  echo -e "  ${RED}✗ [FAIL]${NC} Docker daemon is not accessible or not running!"
  ERRORS=$((ERRORS + 1))
fi

# 3. Docker Compose Plugin Readiness
echo -e "\n${BLUE}[3/8] Checking Docker Compose plugin...${NC}"
if docker compose version &>/dev/null; then
  COMPOSE_VERSION=$(docker compose version --short 2>/dev/null || echo "unknown")
  echo -e "  ${GREEN}✓${NC} Docker Compose is available (version: ${COMPOSE_VERSION})"
else
  echo -e "  ${RED}✗ [FAIL]${NC} Docker Compose V2 is not available!"
  ERRORS=$((ERRORS + 1))
fi

# 4. Host Disk Space Verification (Target >= 15% free or >= 5GB)
echo -e "\n${BLUE}[4/8] Checking host storage capacity...${NC}"
if command -v df &>/dev/null; then
  DISK_INFO=$(df -Pk . | tail -1)
  AVAIL_KB=$(echo "$DISK_INFO" | awk '{print $4}')
  CAPACITY_PCT=$(echo "$DISK_INFO" | awk '{print $5}' | tr -d '%')
  AVAIL_GB=$(( AVAIL_KB / 1024 / 1024 ))

  echo -e "  Storage: ${AVAIL_GB}GB free (${CAPACITY_PCT}% used)"
  if [ "$AVAIL_GB" -lt 5 ]; then
    echo -e "  ${RED}✗ [FAIL]${NC} Available disk space is below safety threshold (< 5GB)!"
    ERRORS=$((ERRORS + 1))
  elif [ "$CAPACITY_PCT" -gt 85 ]; then
    echo -e "  ${YELLOW}⚠ [WARN]${NC} Disk usage is above 85%! Clean dangling Docker images/volumes."
    WARNINGS=$((WARNINGS + 1))
  else
    echo -e "  ${GREEN}✓${NC} Storage capacity is healthy."
  fi
fi

# 5. Host Memory Verification
echo -e "\n${BLUE}[5/8] Checking host available memory...${NC}"
if [ -f /proc/meminfo ]; then
  MEM_AVAIL_KB=$(grep MemAvailable /proc/meminfo | awk '{print $2}')
  MEM_AVAIL_MB=$(( MEM_AVAIL_KB / 1024 ))
  echo -e "  Available Memory: ${MEM_AVAIL_MB}MB"
  if [ "$MEM_AVAIL_MB" -lt 1024 ]; then
    echo -e "  ${YELLOW}⚠ [WARN]${NC} Available memory is under 1GB (${MEM_AVAIL_MB}MB). Risk of container OOM."
    WARNINGS=$((WARNINGS + 1))
  else
    echo -e "  ${GREEN}✓${NC} Memory capacity is healthy."
  fi
else
  echo -e "  ${YELLOW}ℹ [SKIP]${NC} Non-Linux /proc/meminfo environment."
fi

# 6. Public Ingress Port Binding (80 & 443)
echo -e "\n${BLUE}[6/8] Auditing public ingress ports (80, 443)...${NC}"
check_port() {
  local port=$1
  if command -v lsof &>/dev/null; then
    local proc
    proc=$(lsof -ti :"$port" -sTCP:LISTEN 2>/dev/null | head -1 || true)
    if [ -n "$proc" ]; then
      local proc_name
      proc_name=$(ps -p "$proc" -o comm= 2>/dev/null || echo "PID $proc")
      if [[ "$proc_name" =~ docker|nginx ]]; then
        echo -e "  ${GREEN}✓${NC} Port $port is managed by active ingress container ($proc_name)."
      else
        echo -e "  ${YELLOW}⚠ [WARN]${NC} Port $port is in use by host process ($proc_name). Ensure no conflicts."
        WARNINGS=$((WARNINGS + 1))
      fi
    else
      echo -e "  ${GREEN}✓${NC} Port $port is free and available."
    fi
  fi
}
check_port 80
check_port 443

# 7. Production Environment Secrets Guard
echo -e "\n${BLUE}[7/8] Auditing required production secrets...${NC}"
ENV_FILE="${ENV_FILE:-.env.production}"
if [ ! -f "$ENV_FILE" ]; then
  if [ -f ".env" ]; then
    ENV_FILE=".env"
  else
    echo -e "  ${YELLOW}⚠ [WARN]${NC} Neither .env.production nor .env found in current working directory."
    echo -e "  Checking process environment variables instead..."
  fi
fi

check_env_var() {
  local var_name=$1
  local val="${!var_name:-}"
  if [ -z "$val" ] && [ -f "$ENV_FILE" ]; then
    val=$(grep -E "^${var_name}=" "$ENV_FILE" 2>/dev/null | cut -d '=' -f2- | tr -d '"' || true)
  fi

  if [ -z "$val" ]; then
    echo -e "  ${RED}✗ [FAIL]${NC} Mandatory production variable '$var_name' is unset or empty!"
    ERRORS=$((ERRORS + 1))
  elif [[ "$val" =~ changeme|localdev|test_password|000102030405 ]]; then
    echo -e "  ${RED}✗ [FAIL]${NC} Variable '$var_name' contains an insecure default placeholder value!"
    ERRORS=$((ERRORS + 1))
  else
    echo -e "  ${GREEN}✓${NC} Variable '$var_name' is populated with secure value."
  fi
}

check_env_var "POSTGRES_PASSWORD"
check_env_var "APP_DB_PASSWORD"
check_env_var "PLATFORM_DB_PASSWORD"
check_env_var "REDIS_PASSWORD"
check_env_var "BETTER_AUTH_SECRET"
check_env_var "PAYMENT_ENCRYPTION_KEY"
check_env_var "PLATFORM_ADMIN_ENCRYPTION_KEY"
check_env_var "IMPERSONATE_SECRET"
check_env_var "CRON_SECRET"

# 8. TLS/SSL Certificates Audit
echo -e "\n${BLUE}[8/8] Auditing TLS/SSL certificates...${NC}"
CERT_DIR="${CERT_DIR:-nginx_certs}"
CERT_FILE="${CERT_FILE:-${CERT_DIR}/stuvin.com.crt}"
KEY_FILE="${KEY_FILE:-${CERT_DIR}/stuvin.com.key}"

if [ -f "$CERT_FILE" ] && [ -f "$KEY_FILE" ]; then
  EXPIRY_DATE=$(openssl x509 -enddate -noout -in "$CERT_FILE" | cut -d '=' -f2)
  echo -e "  ${GREEN}✓${NC} TLS certificate found: $CERT_FILE"
  echo -e "  Expiry Date: $EXPIRY_DATE"
  if openssl x509 -checkend 604800 -noout -in "$CERT_FILE"; then
    echo -e "  ${GREEN}✓${NC} Certificate is valid for at least the next 7 days."
  else
    echo -e "  ${YELLOW}⚠ [WARN]${NC} Certificate will expire in less than 7 days!"
    WARNINGS=$((WARNINGS + 1))
  fi
else
  echo -e "  ${YELLOW}ℹ [INFO]${NC} Production certs not found at $CERT_FILE (will be mounted via Docker volume on host)."
fi

# Summary Gate
echo -e "\n${BLUE}======================================================================${NC}"
echo -e "  Preflight Results: ${ERRORS} Critical Errors, ${WARNINGS} Warnings"
echo -e "${BLUE}======================================================================${NC}"

if [ "$ERRORS" -gt 0 ]; then
  echo -e "${RED}[ABORT] Preflight check FAILED with $ERRORS errors. Deployment cannot proceed.${NC}\n"
  exit 1
else
  echo -e "${GREEN}[PASSED] Preflight verification complete. System is READY for deployment.${NC}\n"
  exit 0
fi
