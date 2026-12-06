import { prisma } from "@stuvin/db";
import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { deleteSessionCookie, expireCookie } from "better-auth/cookies";
import { issuedCredentialChallenges } from "./issued-credential-challenges";

type Snapshot = { userId: string; accountId: string; password: string };
type RequestContext = { stuvinCredentialSnapshot?: Snapshot };
const challengePaths = [
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/two-factor/verify-otp",
];

/** Run after the two-factor plugin so a reset cannot leave an in-flight login authenticated. */
export function credentialSessionPolicy(): BetterAuthPlugin {
  return {
    id: "credential-session-policy",
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            ctx.path === "/sign-in/email" ||
            challengePaths.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            let userId: string | undefined;
            if (ctx.path === "/sign-in/email") {
              if (typeof ctx.body?.email !== "string") return;
              userId = (
                await prisma.user.findUnique({
                  where: { email: ctx.body.email.trim().toLowerCase() },
                  select: { id: true },
                })
              )?.id;
            } else {
              userId = (await getSessionFromCtx(ctx))?.user.id;
              if (!userId) {
                const cookie = ctx.context.createAuthCookie("two_factor");
                const challenge = await ctx.getSignedCookie(
                  cookie.name,
                  ctx.context.secret,
                );
                if (challenge) {
                  const record =
                    await ctx.context.internalAdapter.findVerificationValue(
                      challenge,
                    );
                  if (record && record.expiresAt > new Date())
                    userId = record.value;
                }
              }
            }
            if (!userId) return; // Native authentication rejects missing users/challenges.
            const user = await prisma.user.findUnique({
              where: { id: userId },
              select: {
                disabledAt: true,
                accounts: {
                  where: { providerId: "credential" },
                  select: { id: true, password: true },
                },
              },
            });
            if (
              !user ||
              user.disabledAt ||
              user.accounts.length !== 1 ||
              !user.accounts[0]?.password
            ) {
              throw new APIError("UNAUTHORIZED", {
                code: "INVALID_EMAIL_OR_PASSWORD",
                message: "Invalid email or password",
              });
            }
            // Better Auth creates a fresh context object per dispatch; this is not global state.
            (
              ctx.context as typeof ctx.context & RequestContext
            ).stuvinCredentialSnapshot = {
              userId,
              accountId: user.accounts[0].id,
              password: user.accounts[0].password,
            };
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) =>
            ctx.path === "/sign-in/email" ||
            challengePaths.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            const pendingTwoFactor = Boolean(
              returned &&
              typeof returned === "object" &&
              "twoFactorRedirect" in returned &&
              returned.twoFactorRedirect === true,
            );
            if (!ctx.context.newSession && !pendingTwoFactor) return;
            const snapshot = (
              ctx.context as typeof ctx.context & RequestContext
            ).stuvinCredentialSnapshot;
            const user = snapshot
              ? await prisma.user.findUnique({
                  where: { id: snapshot.userId },
                  select: {
                    disabledAt: true,
                    accounts: {
                      where: { providerId: "credential" },
                      select: { id: true, password: true },
                    },
                  },
                })
              : null;
            if (
              snapshot &&
              user &&
              !user.disabledAt &&
              user.accounts.length === 1 &&
              user.accounts[0]?.id === snapshot.accountId &&
              user.accounts[0].password === snapshot.password
            )
              return;

            const userId = snapshot?.userId ?? ctx.context.newSession?.user.id;
            const sessionId = ctx.context.newSession?.session.id;
            // Only inspect cookies produced by this dispatch, never client-supplied cookie IDs.
            const identifiers = issuedCredentialChallenges(
              ctx.context.responseHeaders?.getSetCookie() ?? [],
              {
                twoFactor: ctx.context.createAuthCookie("two_factor").name,
                trustDevice: ctx.context.createAuthCookie("trust_device").name,
              },
            );
            if (userId)
              await prisma.$transaction(
                async (tx) => {
                  if (sessionId)
                    await tx.session.deleteMany({
                      where: { id: sessionId, userId },
                    });
                  await tx.verification.deleteMany({
                    where: { value: userId, identifier: { in: identifiers } },
                  });
                  await tx.verification.deleteMany({
                    where: {
                      identifier: {
                        in: identifiers
                          .filter((id) => id.startsWith("2fa-"))
                          .map((id) => `2fa-attempts-${id}`),
                      },
                    },
                  });
                },
                { maxWait: 15000, timeout: 15000 },
              );
            ctx.context.setNewSession(null);
            deleteSessionCookie(ctx, true);
            expireCookie(ctx, ctx.context.createAuthCookie("two_factor"));
            expireCookie(ctx, ctx.context.createAuthCookie("trust_device"));
            throw new APIError("UNAUTHORIZED", {
              code: "CREDENTIALS_CHANGED",
              message:
                "Thông tin đăng nhập đã thay đổi. Vui lòng đăng nhập lại.",
            });
          }),
        },
      ],
    },
  };
}
