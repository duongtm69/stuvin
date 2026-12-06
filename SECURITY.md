# Security Policy — STUVIN

The **STUVIN** team and community take security seriously. We appreciate responsible disclosure of any security vulnerabilities in **STUVIN**.

---

## Reporting a Vulnerability (Báo cáo lỗ hổng bảo mật)

**Please DO NOT report security vulnerabilities through public GitHub Issues, Pull Requests, or public discussions.**

Instead, please email your findings privately to:

- **Email:** `security@stuvin.com`

Please include:
1. A clear description of the vulnerability and its potential impact.
2. Step-by-step reproduction instructions or a minimal proof of concept.
3. Affected file paths, endpoints, or packages (e.g., `packages/db`, `packages/auth`, `packages/finance`, `apps/web`).

### Response Timeline
- **Acknowledgment:** Within 48 hours of receipt.
- **Triage & Assessment:** Within 5 business days.
- **Remediation & Disclosure:** Coordinated fix and public advisory once patched.

---

## Priority Security Scope

We are especially interested in reports involving:
- **Multi-Tenant Isolation / RLS Bypass:** Any ability for one Studio or user to read or mutate another Studio's data across `organizationId` boundaries or PostgreSQL `FORCE ROW LEVEL SECURITY`.
- **Authentication, Session & 2FA:** Better Auth session handoff, impersonation token enforcement (`OBSERVE` vs `ACT`), password reset token leakage, or privilege escalation.
- **Payment & Ledger Integrity:** Webhook signature verification bypass (Stripe, PayPal, Polar, SePay, VNPay), amount/currency tampering, or race conditions in checkout/refunds.
- **XSS / CSRF / Ingress Hardening:** Bypassing HTML sanitizers, CSP headers, or trusted proxy header validation (`X-STUVIN-Proxy-Secret`).
