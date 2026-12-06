import { prisma, type PrismaClient } from "@stuvin/db";
import bcrypt from "bcryptjs";
import { passwordResetTokenDigest } from "./password-reset-token";

export class PasswordResetError extends Error {
  constructor(
    readonly code:
      | "INVALID_REQUEST"
      | "INVALID_RESET_TOKEN"
      | "CREDENTIALS_REQUIRE_RECONCILIATION",
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "PasswordResetError";
  }
}

export interface ResetPasswordInput {
  email: string;
  token: string;
  newPassword: string;
}

const invalidToken = () =>
  new PasswordResetError(
    "INVALID_RESET_TOKEN",
    400,
    "Liên kết đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được sử dụng.",
  );

/** Global identity operation. A valid reset credential is required; no tenant is invented. */
export async function resetPasswordWithToken(
  input: ResetPasswordInput,
  db: PrismaClient = prisma,
): Promise<{ revokedSessions: number }> {
  if (
    typeof input?.email !== "string" ||
    input.email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()) ||
    typeof input.token !== "string" ||
    !/^rst_[a-f0-9]{48}$/.test(input.token) ||
    typeof input.newPassword !== "string" ||
    input.newPassword.length < 8 ||
    Buffer.byteLength(input.newPassword, "utf8") > 72
  )
    throw new PasswordResetError(
      "INVALID_REQUEST",
      400,
      "Email, mã xác thực hoặc mật khẩu không hợp lệ. Mật khẩu cần ít nhất 8 ký tự và không quá 72 byte UTF-8.",
    );

  const email = input.email.trim().toLowerCase(),
    identifier = `reset_pwd_${email}`;
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, disabledAt: true },
  });
  if (!user || user.disabledAt) throw invalidToken();
  const tokenDigest = passwordResetTokenDigest(user.id, email, input.token);
  // Avoid bcrypt work for arbitrary invalid tokens. Authority is checked again under locks.
  const pointer = await db.verification.findFirst({
    where: { identifier, value: tokenDigest, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (!pointer) throw invalidToken();

  return db.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM users WHERE id=${user.id} FOR UPDATE`;
      if (locked.length !== 1) throw invalidToken();
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: { email: true, disabledAt: true },
      });
      if (!current || current.disabledAt || current.email !== email)
        throw invalidToken();
      const tokens = await tx.$queryRaw<{ id: string; expiresAt: Date }[]>`
      SELECT id, "expiresAt" FROM verifications
      WHERE identifier=${identifier} AND value=${tokenDigest} ORDER BY id FOR UPDATE`;
      if (tokens.length !== 1 || tokens[0]!.expiresAt.getTime() <= Date.now())
        throw invalidToken();

      await tx.$queryRaw`SELECT id FROM accounts WHERE "userId"=${user.id} AND "providerId"='credential' ORDER BY id FOR UPDATE`;
      const accounts = await tx.account.findMany({
        where: { userId: user.id, providerId: "credential" },
        select: { id: true },
      });
      if (accounts.length > 1)
        throw new PasswordResetError(
          "CREDENTIALS_REQUIRE_RECONCILIATION",
          409,
          "Thông tin đăng nhập cần được đối soát trước khi đặt lại mật khẩu.",
        );
      // Only the request holding the still-valid token may do expensive password work.
      // Competing requests recheck under the user lock and never hash a consumed token.
      const password = await bcrypt.hash(input.newPassword, 10);
      // The password belongs to the credential provider, never the first OAuth account.
      if (accounts[0])
        await tx.account.update({
          where: { id: accounts[0].id },
          data: { password },
        });
      else
        await tx.account.create({
          data: {
            userId: user.id,
            accountId: user.id,
            providerId: "credential",
            password,
          },
        });

      const challenges = await tx.verification.findMany({
        where: {
          value: user.id,
          OR: [
            { identifier: { startsWith: "2fa-" } },
            { identifier: { startsWith: "trust-device-" } },
          ],
        },
        select: { id: true, identifier: true },
      });
      const revoked = await tx.session.deleteMany({
        where: { userId: user.id },
      });
      const revokedAdmin = await tx.adminSession.deleteMany({
        where: { userId: user.id },
      });
      await tx.verification.delete({ where: { id: tokens[0]!.id } });
      await tx.verification.deleteMany({
        where: {
          OR: [
            { identifier },
            { id: { in: challenges.map((row) => row.id) } },
            {
              identifier: {
                in: challenges
                  .filter((row) => row.identifier.startsWith("2fa-"))
                  .map((row) => `2fa-attempts-${row.identifier}`),
              },
            },
          ],
        },
      });
      // A blocked session delete must not allow a token to expire before the reset commits.
      if (tokens[0]!.expiresAt.getTime() <= Date.now()) throw invalidToken();
      return { revokedSessions: revoked.count + revokedAdmin.count };
    },
    { maxWait: 5000, timeout: 5000 },
  );
}
