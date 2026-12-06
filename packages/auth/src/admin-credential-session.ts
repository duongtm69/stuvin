import { platformPrisma, type PrismaClient } from "@stuvin/db";
import bcrypt from "bcryptjs";

const platformRoles = { select: { role: { select: { name: true, permissions: { select: { permissionId: true } } } } } } as const;
function eligible(user: { isSuperAdmin: boolean; platformRoleAssignments: { role: { name: string; permissions: { permissionId: string }[] } }[] }) {
  return user.isSuperAdmin || user.platformRoleAssignments.some(({ role }) => role.name === 'SUPER_ADMIN' || role.permissions.length > 0);
}

export class CredentialLoginError extends Error {
  readonly status = 401;
  constructor() {
    super("Email hoặc mật khẩu không đúng");
    this.name = "CredentialLoginError";
  }
}

/** Platform identity login; serialize the final credential check and session with password reset. */
export async function createAdminCredentialSession(
  input: {
    email: string;
    password: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  },
  db: PrismaClient = platformPrisma,
): Promise<{ sessionId: string; requiresTwoFactor: boolean; expiresAt: Date }> {
  if (
    typeof input?.email !== "string" ||
    input.email.length > 254 ||
    typeof input.password !== "string" ||
    !input.password ||
    input.password.length > 4096
  )
    throw new CredentialLoginError();
  const email = input.email.trim().toLowerCase();
  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      isSuperAdmin: true,
      disabledAt: true,
      platformRoleAssignments: platformRoles,
      accounts: {
        where: { providerId: "credential" },
        select: { id: true, password: true },
      },
    },
  });
  const account = user?.accounts[0];
  if (
    !user || !eligible(user) ||
    user.disabledAt ||
    user.accounts.length !== 1 ||
    !account?.password ||
    !(await bcrypt.compare(input.password, account.password))
  )
    throw new CredentialLoginError();

  return db.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM users WHERE id=${user.id} FOR UPDATE`;
      if (rows.length !== 1) throw new CredentialLoginError();
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: {
          isSuperAdmin: true,
          disabledAt: true,
          twoFactorEnabled: true,
          platformRoleAssignments: platformRoles,
          accounts: {
            where: { providerId: "credential" },
            select: { id: true, password: true },
          },
        },
      });
      if (
        !current || !eligible(current) ||
        current.disabledAt ||
        current.accounts.length !== 1 ||
        current.accounts[0]?.id !== account.id ||
        current.accounts[0].password !== account.password
      )
        throw new CredentialLoginError();
      const existing = await tx.adminSession.findMany({
        where: { userId: user.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      if (existing.length >= 3)
        await tx.adminSession.deleteMany({
          where: {
            userId: user.id,
            id: {
              in: existing.slice(0, existing.length - 2).map((row) => row.id),
            },
          },
        });
      const requiresTwoFactor = current.twoFactorEnabled;
      const expiresAt = new Date(
        Date.now() + 15 * 60_000,
      );
      const session = await tx.adminSession.create({
        data: {
          userId: user.id,
          pendingTwoFactor: true,
          twoFactorVerified: false,
          expiresAt,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        },
      });
      return { sessionId: session.id, requiresTwoFactor, expiresAt };
    },
    { maxWait: 15000, timeout: 15000 },
  );
}
