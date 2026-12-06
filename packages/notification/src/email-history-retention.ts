import { platformPrisma, Prisma, type PrismaClient } from "@stuvin/db";

/** User-approved history lifetime after a closed outcome. Open reconciliation is held. */
export const EMAIL_HISTORY_RETENTION_DAYS = 180;
export interface EmailHistoryRetentionResult {
  scanned: number;
  journals: number;
  attempts: number;
  receipts: number;
  verifications: number;
  orphanReceipts: number;
  held: number;
}
export class EmailHistoryRetention {
  constructor(private readonly db: PrismaClient = platformPrisma) {}
  async run(limit = 50): Promise<EmailHistoryRetentionResult> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error("Email history batch must be from 1 to 100");
    const now = new Date();
    const cutoff = new Date(
      now.getTime() - EMAIL_HISTORY_RETENTION_DAYS * 86400_000,
    );
    // A late, lower-priority receipt can close without changing the journal's
    // outcome. Keep its full history window and any live provider reconciliation.
    const heldHistory = Prisma.sql`
      EXISTS(SELECT 1 FROM email_dispatch_provider_receipts r WHERE r."dispatchId"=d.id
        AND (r.status IN ('RECEIVED','CONFLICT')
          OR GREATEST(r."receivedAt",r."processedAt",r."updatedAt") >= ${cutoff}))
      OR EXISTS(SELECT 1 FROM email_dispatch_verifications v WHERE v."dispatchId"=d.id
        AND v."appliedAt" IS NULL AND v.outcome IN ('PENDING','VERIFIED') AND v."expiresAt">${now})`;
    // Privileged system housekeeping. No caller-supplied tenant, identity, IDs or clock.
    const candidates = await this.db.$queryRaw<{ id: string }[]>`
      SELECT d.id FROM email_dispatches d
      WHERE d.state IN ('DELIVERED','BOUNCED','FAILED','COMPLAINED','EXPIRED','CANCELLED')
        AND d."payloadCiphertext" IS NULL AND NOT d."deliveryConflict"
        AND (d."errorCode" IS NULL OR d."errorCode"<>'EMAIL_HISTORY_PROOF_MISSING')
        AND COALESCE(d."historyClosedAt",d."updatedAt") < ${cutoff}
        AND (d."historyPurgedAt" IS NULL
          OR EXISTS(SELECT 1 FROM email_dispatch_attempts a WHERE a."dispatchId"=d.id)
          OR EXISTS(SELECT 1 FROM email_dispatch_provider_receipts r WHERE r."dispatchId"=d.id)
          OR EXISTS(SELECT 1 FROM email_dispatch_verifications v WHERE v."dispatchId"=d.id AND v."createdAt"<${cutoff}
            AND COALESCE(v."checkedAt",v."createdAt")<${cutoff} AND COALESCE(v."appliedAt",v."createdAt")<${cutoff}))
        AND NOT (${heldHistory})
      ORDER BY COALESCE(d."historyClosedAt",d."updatedAt"),d.id LIMIT ${limit}`;
    const result = {
      scanned: candidates.length,
      journals: 0,
      attempts: 0,
      receipts: 0,
      verifications: 0,
      orphanReceipts: 0,
      held: 0,
    };
    for (const candidate of candidates) {
      const outcome = await this.db.$transaction(async (tx) => {
        // Same lock order as receipt processing: journal, then receipt metadata.
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT d.id FROM email_dispatches d WHERE d.id=${candidate.id}
          AND d.state IN ('DELIVERED','BOUNCED','FAILED','COMPLAINED','EXPIRED','CANCELLED')
          AND d."payloadCiphertext" IS NULL AND NOT d."deliveryConflict"
          AND (d."errorCode" IS NULL OR d."errorCode"<>'EMAIL_HISTORY_PROOF_MISSING')
          AND COALESCE(d."historyClosedAt",d."updatedAt") < ${cutoff}
          AND NOT (${heldHistory})
          FOR UPDATE SKIP LOCKED`;
        if (!locked.length) return null;
        await tx.$queryRaw`SELECT id FROM email_dispatch_provider_receipts WHERE "dispatchId"=${candidate.id} FOR UPDATE`;
        const [history] = await tx.$queryRaw<{ held: boolean }[]>`
          SELECT (${heldHistory}) AS held FROM email_dispatches d WHERE d.id=${candidate.id}`;
        if (!history || history.held) return null;
        const row = await tx.emailDispatch.findUniqueOrThrow({
          where: { id: candidate.id },
        });
        const registered = await tx.emailDispatchAttempt.count({
          where: { dispatchId: candidate.id },
        });
        if (
          row.historyPurgedAt &&
          !registered &&
          !(await tx.emailDispatchProviderReceipt.count({
            where: { dispatchId: row.id },
          })) &&
          !(await tx.emailDispatchVerification.count({
            where: {
              dispatchId: row.id,
              createdAt: { lt: cutoff },
              AND: [
                { OR: [{ checkedAt: null }, { checkedAt: { lt: cutoff } }] },
                { OR: [{ appliedAt: null }, { appliedAt: { lt: cutoff } }] },
              ],
            },
          }))
        )
          return null;
        const requiresProof =
          !["EXPIRED", "CANCELLED"].includes(row.state) ||
          row.attemptCount > 0 ||
          registered > 0 ||
          row.attemptProofRegistered;
        if (
          requiresProof &&
          (!row.firstAttemptAt ||
            row.attemptCount < 1 ||
            (!registered && !row.attemptProofRegistered) ||
            (!row.historyPurgedAt && registered !== row.attemptCount))
        ) {
          await tx.emailDispatch.update({
            where: { id: row.id },
            data: {
              errorCode: "EMAIL_HISTORY_PROOF_MISSING",
              updatedAt: row.updatedAt,
            },
          });
          await tx.adminAuditLog.create({
            data: {
              actorId: "system:email-history-retention",
              action: "email.history_retention_held",
              targetType: "EmailDispatch",
              targetId: row.id,
              targetOrgId: row.organizationId,
              actingMode: "DIRECT",
              metadata: {
                reason: "EMAIL_HISTORY_PROOF_MISSING",
                source: "email-journal-worker",
              },
            },
          });
          return { attempts: 0, receipts: 0, verifications: 0, held: true };
        }
        const attempts = await tx.$executeRaw`
          WITH obsolete AS (SELECT id FROM email_dispatch_attempts WHERE "dispatchId"=${row.id} ORDER BY number LIMIT 1000)
          DELETE FROM email_dispatch_attempts a USING obsolete WHERE a.id=obsolete.id`;
        const receipts = await tx.$executeRaw`
          WITH obsolete AS (SELECT id FROM email_dispatch_provider_receipts WHERE "dispatchId"=${row.id}
            AND status IN ('APPLIED','IGNORED') ORDER BY "occurredAt",id LIMIT 1000)
          DELETE FROM email_dispatch_provider_receipts r USING obsolete WHERE r.id=obsolete.id`;
        const verifications = await tx.$executeRaw`
          WITH obsolete AS (SELECT id FROM email_dispatch_verifications WHERE "dispatchId"=${row.id}
            AND "createdAt"<${cutoff} AND COALESCE("checkedAt","createdAt")<${cutoff}
            AND COALESCE("appliedAt","createdAt")<${cutoff} ORDER BY "createdAt",id LIMIT 1000)
          DELETE FROM email_dispatch_verifications v USING obsolete WHERE v.id=obsolete.id`;
        await tx.emailDispatch.update({
          where: { id: row.id },
          data: {
            historyPurgedAt: new Date(),
            attemptProofRegistered:
              row.attemptProofRegistered || registered > 0,
            updatedAt: row.updatedAt,
          },
        });
        await tx.adminAuditLog.create({
          data: {
            actorId: "system:email-history-retention",
            action: "email.history_purged",
            targetType: "EmailDispatch",
            targetId: row.id,
            targetOrgId: row.organizationId,
            actingMode: "DIRECT",
            metadata: {
              retentionDays: EMAIL_HISTORY_RETENTION_DAYS,
              attempts,
              receipts,
              verifications,
              source: "email-journal-worker",
            },
          },
        });
        return { attempts, receipts, verifications, held: false };
      });
      if (outcome) {
        if (outcome.held) result.held++;
        else result.journals++;
        result.attempts += outcome.attempts;
        result.receipts += outcome.receipts;
        result.verifications += outcome.verifications;
      }
    }
    // A receipt received long ago may only have been reconciled recently.
    // Keep its full closed-history window after the last processing or metadata update.
    result.orphanReceipts = await this.db.$transaction(async (tx) => {
      const count = await tx.$executeRaw`
      WITH expired AS (
        SELECT id FROM email_dispatch_provider_receipts WHERE "dispatchId" IS NULL
        AND status IN ('APPLIED','IGNORED') AND "receivedAt" < ${cutoff}
        AND COALESCE("processedAt","updatedAt") < ${cutoff} AND "updatedAt" < ${cutoff}
        ORDER BY "receivedAt",id LIMIT ${limit} FOR UPDATE SKIP LOCKED
      ) DELETE FROM email_dispatch_provider_receipts r USING expired WHERE r.id=expired.id`;
      if (count)
        await tx.adminAuditLog.create({
          data: {
            actorId: "system:email-history-retention",
            action: "email.orphan_receipt_history_purged",
            targetType: "EmailReceiptHistory",
            targetId: "closed-orphan-receipts",
            actingMode: "DIRECT",
            metadata: {
              retentionDays: EMAIL_HISTORY_RETENTION_DAYS,
              count,
              source: "email-journal-worker",
            },
          },
        });
      return count;
    });
    return result;
  }
}
