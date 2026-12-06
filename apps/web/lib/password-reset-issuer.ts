import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma, type Prisma, type PrismaClient } from "@stuvin/db";
import { passwordResetTokenDigest, requirePermission } from "@stuvin/auth";
import { renderStuvinEmail } from "@stuvin/notification";
import { teacherResetUserId } from "./teacher-reset-target";
import {
  createEmailDeliveryRuntime,
  emailCommandKey,
  type EmailDeliveryRuntime,
} from "@/lib/email-delivery-service";

export class ResetIssuanceError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = "ResetIssuanceError";
  }
}
export type ResetSubject =
  | { kind: "PUBLIC"; email: string }
  | { kind: "ACCOUNT"; userId: string }
  | {
      kind: "STAFF";
      actorId: string;
      organizationId: string;
      membershipId: string;
    }
  | { kind: "TEACHER"; actorId: string; sessionId: string; organizationId: string; teacherId: string };
export type ResetIssuanceResult =
  | { outcome: "QUEUED"; dispatchId: string }
  | { outcome: "SUPPRESSED" | "NOT_FOUND" };
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const resetSubjectRateKey = (email: string) =>
  `password-reset:v1:subject:${digest(email.trim().toLowerCase())}`;
export const resetSourceRateKey = (source: string) =>
  `password-reset:v1:source:${digest(source)}`;

/** Atomic, bounded counters shared by replicas. lastRequest is the fixed window start. */
async function consumeWindow(
  tx: Prisma.TransactionClient,
  key: string,
  limit: number,
  windowMs: number,
  now: number,
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ count: number }[]>`
    INSERT INTO auth_rate_limits (id,"key",count,"lastRequest")
    VALUES (${randomUUID()},${key},1,${BigInt(now)})
    ON CONFLICT ("key") DO UPDATE SET
      count=CASE WHEN auth_rate_limits."lastRequest"<=${BigInt(now - windowMs)}
        THEN 1 ELSE LEAST(auth_rate_limits.count+1,${limit + 1}) END,
      "lastRequest"=CASE WHEN auth_rate_limits."lastRequest"<=${BigInt(now - windowMs)}
        THEN ${BigInt(now)} ELSE auth_rate_limits."lastRequest" END
    RETURNING count`;
  return rows[0]!.count <= limit;
}

/** Never wait in the inverse order of existing organization/profile writers. */
async function teacherResetMetadataLock(query: Promise<unknown>): Promise<void> {
  try { await query; }
  catch (error) {
    const failure = error as { code?: unknown; meta?: { code?: unknown } };
    if (failure?.code === "P2010" && failure.meta?.code === "55P03") {
      throw new ResetIssuanceError("RESET_IDENTITY_BUSY", 409);
    }
    throw error;
  }
}

/** The Teacher action resolves explicit account links inside the tenant context. */
async function teacherPointer(tx: Prisma.TransactionClient, organizationId: string, teacherId: string, lock = false) {
  // Existing profile writers acquire staff/instructor locks in different orders. Fail closed
  // on a held profile lock rather than creating an inverse wait/deadlock in reset issuance.
  if (lock) await teacherResetMetadataLock(tx.$queryRaw`SELECT id FROM instructor_profiles WHERE id=${teacherId} AND "organizationId"=${organizationId} FOR SHARE NOWAIT`);
  const teacher = await tx.instructorProfile.findFirst({ where: { id: teacherId, organizationId, deletedAt: null }, select: {
    organizationId: true, userId: true, deletedAt: true, staffProfileId: true,
    staffProfile: { select: { id: true, organizationId: true, userId: true, deletedAt: true } },
  } });
  if (lock && teacher?.staffProfileId) await teacherResetMetadataLock(tx.$queryRaw`SELECT id FROM staff_profiles WHERE id=${teacher.staffProfileId} AND "organizationId"=${organizationId} FOR SHARE NOWAIT`);
  // Re-read the joined link after acquiring both locks; it may have changed while waiting.
  const current = lock ? await tx.instructorProfile.findFirst({ where: { id: teacherId, organizationId, deletedAt: null }, select: {
    organizationId: true, userId: true, deletedAt: true, staffProfileId: true,
    staffProfile: { select: { id: true, organizationId: true, userId: true, deletedAt: true } },
  } }) : teacher;
  const userId = teacherResetUserId(organizationId, current);
  if (!userId) return null;
  const membership = await tx.membership.findFirst({ where: { organizationId, userId, deletedAt: null }, select: { id: true } });
  return membership ? { id: userId } : null;
}

async function teacherActorSession(tx: Prisma.TransactionClient, actorId: string, sessionId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT s.id FROM sessions s JOIN users u ON u.id=s."userId"
    WHERE s.id=${sessionId} AND s."userId"=${actorId} AND u."disabledAt" IS NULL AND s."expiresAt">clock_timestamp()`;
  if (rows.length !== 1) throw new ResetIssuanceError("RESET_SESSION_UNAVAILABLE", 401);
}

/** All issuers share the consumer's user lock and one token/journal transaction. */
export class PasswordResetIssuer {
  constructor(
    readonly origin: string,
    readonly runtime: EmailDeliveryRuntime,
    private readonly db: PrismaClient = prisma,
  ) {}

  async request(
    subject: ResetSubject,
    source: string,
  ): Promise<ResetIssuanceResult> {
    if (subject.kind === "STAFF" || subject.kind === "TEACHER")
      await requirePermission(
        subject.actorId,
        subject.organizationId,
        "org.members.manage",
      );
    if (!source || source.length > 200)
      throw new ResetIssuanceError("RESET_SOURCE_INVALID", 400);
    const sourceAllowed = await this.db.$transaction(
      (tx) =>
        consumeWindow(tx, resetSourceRateKey(source), 60, 600_000, Date.now()),
      { maxWait: 5000, timeout: 5000 },
    );
    if (!sourceAllowed) throw new ResetIssuanceError("RESET_RATE_LIMITED", 429);

    const pointer =
      subject.kind === "PUBLIC"
        ? await this.db.user.findUnique({
            where: { email: subject.email.trim().toLowerCase() },
            select: { id: true },
          })
        : subject.kind === "ACCOUNT"
          ? { id: subject.userId }
          : await this.db.$transaction(
              async (tx) => {
                await tx.$executeRaw`SELECT set_config('app.current_organization_id',${subject.organizationId},true),set_config('app.current_user_id','',true)`;
                if (subject.kind === "TEACHER") return teacherPointer(tx, subject.organizationId, subject.teacherId);
                const member = await tx.membership.findFirst({
                  where: {
                    id: subject.membershipId,
                    organizationId: subject.organizationId,
                    deletedAt: null,
                    role: {
                      in: ["ADMIN", "OPERATOR", "FRONT_DESK", "INSTRUCTOR"],
                    },
                  },
                  select: { userId: true },
                });
                return member ? { id: member.userId } : null;
              },
              { maxWait: 5000, timeout: 5000 },
            );
    if (!pointer) return { outcome: "NOT_FOUND" };

    const issued = await this.db.$transaction(
      async (tx): Promise<ResetIssuanceResult> => {
        if (subject.kind === "TEACHER") {
          // Stable order prevents two staff resetting one another from deadlocking on user locks.
          await tx.$queryRaw`SELECT id FROM users WHERE id IN (${pointer.id},${subject.actorId}) ORDER BY id FOR UPDATE`;
          await tx.$queryRaw`SELECT id FROM sessions WHERE id=${subject.sessionId} AND "userId"=${subject.actorId} FOR SHARE`;
          await teacherActorSession(tx, subject.actorId, subject.sessionId);
        } else {
          await tx.$queryRaw`SELECT id FROM users WHERE id=${pointer.id} FOR UPDATE`;
        }
        const user = await tx.user.findUnique({
          where: { id: pointer.id },
          select: { id: true, email: true, name: true, disabledAt: true },
        });
        if (!user || user.disabledAt) return { outcome: "NOT_FOUND" };
        const email = user.email.trim().toLowerCase();
        if (
          subject.kind === "PUBLIC" &&
          email !== subject.email.trim().toLowerCase()
        )
          return { outcome: "NOT_FOUND" };
        if (subject.kind === "STAFF" || subject.kind === "TEACHER") {
          await tx.$executeRaw`SELECT set_config('app.current_organization_id',${subject.organizationId},true),set_config('app.current_user_id','',true)`;
          if (subject.kind === "TEACHER") {
            // Staff PATCH/DELETE take organization -> user/membership locks. User-first
            // credential serialization therefore requires a nonwaiting organization lock.
            await teacherResetMetadataLock(tx.$queryRaw`SELECT id FROM organizations WHERE id=${subject.organizationId} FOR SHARE NOWAIT`);
          }
          await tx.$queryRaw`SELECT id FROM memberships WHERE "organizationId"=${subject.organizationId} AND ("userId"=${user.id} OR "userId"=${subject.actorId}) ORDER BY id FOR SHARE`;
          const [member, actor] = await Promise.all([
            tx.membership.findFirst({
              where: {
                ...(subject.kind === "STAFF" ? { id: subject.membershipId } : {}),
                userId: user.id,
                organizationId: subject.organizationId,
                deletedAt: null,
                role: { in: ["ADMIN", "OPERATOR", "FRONT_DESK", "INSTRUCTOR"] },
              },
              select: { id: true },
            }),
            tx.membership.findFirst({
              where: {
                userId: subject.actorId,
                organizationId: subject.organizationId,
                deletedAt: null,
                user: { disabledAt: null },
              },
              select: { id: true },
            }),
          ]);
          if (!member) return { outcome: "NOT_FOUND" };
          if (subject.kind === "TEACHER") {
            const current = await teacherPointer(tx, subject.organizationId, subject.teacherId, true);
            if (current?.id !== user.id) return { outcome: "NOT_FOUND" };
          }
          if (!actor) throw new ResetIssuanceError("RESET_FORBIDDEN", 403);
          if (subject.kind === "STAFF") await tx.$queryRaw`SELECT id FROM organizations WHERE id=${subject.organizationId} FOR SHARE`;
          const organization = await tx.organization.findFirst({
            where: { id: subject.organizationId, deletedAt: null },
            select: { id: true },
          });
          if (!organization)
            throw new ResetIssuanceError("RESET_FORBIDDEN", 403);
          await tx.$queryRaw`SELECT id FROM platform_subscriptions WHERE "organizationId"=${subject.organizationId} FOR SHARE`;
          await requirePermission(
            subject.actorId,
            subject.organizationId,
            "org.members.manage",
            tx,
          );
        }
        if (subject.kind === "TEACHER" && !this.runtime.transport) {
          // A Teacher action cannot acknowledge an unconfigured delivery path.
          // Other issuer modes retain their existing durable-queue policy.
          throw new ResetIssuanceError("RESET_PROVIDER_NOT_CONFIGURED", 503);
        }
        await tx.$executeRaw`SELECT set_config('app.current_organization_id','',true),set_config('app.current_user_id',${user.id},true)`;
        const now = Date.now(),
          key = resetSubjectRateKey(email);
        if (!(await consumeWindow(tx, `${key}:cooldown`, 1, 60_000, now)))
          return { outcome: "SUPPRESSED" };
        if (!(await consumeWindow(tx, `${key}:hour`, 3, 3600_000, now)))
          return { outcome: "SUPPRESSED" };

        // Session expiry can occur while waiting for membership, profile or subscription locks.
        if (subject.kind === "TEACHER") await teacherActorSession(tx, subject.actorId, subject.sessionId);
        const token = `rst_${randomBytes(24).toString("hex")}`;
        const expiresAt = new Date(now + 3600_000);
        const url = new URL("/reset-password", this.origin);
        url.hash = new URLSearchParams({ token, email }).toString();
        const rendered = renderStuvinEmail({
          templateKey: "password_reset_request",
          locale: "vi",
          variables: {
            userName: user.name || "Hội viên",
            resetUrl: url.toString(),
            expirationHours: 1,
          },
        });
        await tx.verification.deleteMany({
          where: { identifier: `reset_pwd_${email}` },
        });
        await tx.verification.create({
          data: {
            identifier: `reset_pwd_${email}`,
            value: passwordResetTokenDigest(user.id, email, token),
            expiresAt,
          },
        });
        await tx.emailDispatch.updateMany({
          where: {
            scope: "ACCOUNT",
            userId: user.id,
            purpose: "password_reset_request",
            state: { in: ["PENDING", "REJECTED"] },
          },
          data: {
            state: "CANCELLED",
            payloadCiphertext: null,
            errorCode: "EMAIL_SUPERSEDED",
            historyClosedAt: new Date(),
          },
        });
        const queued = await this.runtime.journal.enqueueInTransaction(
          tx,
          { kind: "ACCOUNT", userId: user.id },
          {
            commandKey: emailCommandKey("password-reset", user.id, token),
            purpose: "password_reset_request",
            expiresAt,
            payload: {
              from: this.runtime.sender,
              to: email,
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
            },
          },
        );
        if (subject.kind === "TEACHER") {
          await tx.$executeRaw`SELECT set_config('app.current_organization_id',${subject.organizationId},true),set_config('app.current_user_id',${subject.actorId},true)`;
          await tx.auditLogBusiness.create({ data: {
            organizationId: subject.organizationId, actorId: subject.actorId,
            entity: "TeacherPasswordReset", entityId: subject.teacherId, action: "requested",
            metadata: { subjectUserId: user.id, dispatchId: queued.id },
          } });
          // Token replacement, journal enqueue and audit may themselves block.
          // Reject expiry after any of those waits before the transaction can commit.
          await teacherActorSession(tx, subject.actorId, subject.sessionId);
        }
        return { outcome: "QUEUED", dispatchId: queued.id };
      },
      { maxWait: 5000, timeout: 5000 },
    );

    if (issued.outcome === "QUEUED" && this.runtime.transport) {
      // Issuance is committed. An HTTP/acknowledgement failure must preserve the durable command.
      try {
        await this.runtime.journal.dispatch(
          { kind: "ACCOUNT", userId: pointer.id },
          issued.dispatchId,
          this.runtime.transport,
        );
      } catch (error) {
        console.warn("[PasswordReset] Email dispatch requires recovery", {
          type: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }
    return issued;
  }
}

export function createPasswordResetIssuer(origin: string): PasswordResetIssuer {
  return new PasswordResetIssuer(origin, createEmailDeliveryRuntime());
}
