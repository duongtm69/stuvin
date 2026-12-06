import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { prisma, platformPrisma as db } from "@stuvin/db";
import { EmailJournal, ResendJournalTransport } from "@stuvin/notification";
import type { EmailDeliveryRuntime } from "../../lib/email-delivery-service";

/** Actual HTTP provider fixture, explicitly confined to loopback. No delivery outside the test. */
export function emailDeliveryFixture(prefix: string) {
  const suffix = randomUUID().replaceAll("-", ""),
    org = `email_helper_${prefix}_${suffix}`,
    enOrg = `email_helper_en_${suffix}`,
    viOrg = `email_helper_vi_${suffix}`,
    user = `email_helper_user_${suffix}`;
  const keys = {
    currentId: "email-test-v1",
    keys: { "email-test-v1": randomBytes(32).toString("hex") },
  };
  const journal = new EmailJournal(keys);
  const wire: {
    key: string;
    body: {
      to: string[];
      subject: string;
      html?: string;
      text?: string;
      tags?: { name: string; value: string }[];
    };
    committed: boolean;
  }[] = [];
  const lookups: string[] = [];
  let rejectionStatus = 422;
  let lookupEvent = "delivered";
  let server: Server | undefined,
    base = "",
    mode: "accept" | "reject" | "drop" = "accept";
  const runtime: EmailDeliveryRuntime = {
    journal,
    keys,
    sender: "STUVIN <test@example.invalid>",
    transport: new ResendJournalTransport(
      "isolated_provider_key",
      (_url, init) => fetch(base, init),
    ),
  };
  return {
    org,
    enOrg,
    viOrg,
    user,
    recipient: `${user}@example.invalid`,
    runtime,
    wire,
    lookups,
    setLookupEvent(value: string) {
      lookupEvent = value;
    },
    lookupFetch: (
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => fetch(`${base}${new URL(String(input)).pathname}`, init),
    setRejectedStatus(value: number) {
      rejectionStatus = value;
    },
    setMode(value: typeof mode) {
      mode = value;
    },
    async setup() {
      const rows = await prisma.$queryRaw<
        { current_user: string }[]
      >`SELECT current_user`;
      if (rows[0]?.current_user !== "stuvin_app")
        throw new Error("Email gate requires app role");
      await db.organization.createMany({
        data: [
          { id: org, slug: org, name: "STUVIN Email Gate", locale: "vi-VN" },
          {
            id: enOrg,
            slug: enOrg,
            name: "STUVIN English Gate",
            locale: "en-US",
          },
          {
            id: viOrg,
            slug: viOrg,
            name: "STUVIN Vietnamese Gate",
            locale: "vi-VN",
          },
        ],
      });
      await db.user.create({
        data: {
          id: user,
          email: `${user}@example.invalid`,
          name: "STUVIN Email Gate",
        },
      });
      server = createServer(async (req, res) => {
        try {
          if (req.method === "GET") {
            lookups.push(req.url ?? "");
            const providerId = decodeURIComponent(req.url!.split("/").at(-1)!),
              id = providerId.replace(/^accepted_/, ""),
              posted = wire.find((value) => value.key === `email/${id}`);
            const row = await db.emailDispatch.findUnique({ where: { id } });
            if (!row || !posted) {
              res.statusCode = 404;
              res.end();
              return;
            }
            res.setHeader("content-type", "application/json");
            res.end(
              JSON.stringify({
                object: "email",
                id: providerId,
                to: posted.body.to,
                cc: [],
                bcc: [],
                created_at: row.firstAttemptAt!.toISOString(),
                tags: posted.body.tags,
                last_event: lookupEvent,
                html: "Private provider lookup fixture body",
              }),
            );
            return;
          }
          let raw = "";
          for await (const chunk of req) raw += chunk.toString();
          const key = String(req.headers["idempotency-key"] ?? ""),
            id = key.slice("email/".length);
          const persisted = await db.emailDispatch.findUnique({
            where: { id },
          });
          wire.push({
            key,
            body: JSON.parse(raw),
            committed: persisted?.state === "PROCESSING",
          });
          if (mode === "drop") {
            res.destroy();
            return;
          }
          res.setHeader("content-type", "application/json");
          res.statusCode = mode === "reject" ? rejectionStatus : 200;
          res.end(
            JSON.stringify(
              mode === "reject"
                ? { error: "Recipient rejected by declared provider fixture" }
                : { id: `accepted_${id}` },
            ),
          );
        } catch {
          res.statusCode = 500;
          res.end("{}");
        }
      });
      await new Promise<void>((resolve) =>
        server!.listen(0, "127.0.0.1", resolve),
      );
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No email provider fixture listener");
      base = `http://127.0.0.1:${address.port}`;
    },
    async cleanup() {
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server!.close(() => resolve()));
      }
      await db.emailDeliveryLog.deleteMany({
        where: { organizationId: { in: [org, enOrg, viOrg] } },
      });
      await db.auditLogBusiness.deleteMany({
        where: {
          organizationId: { in: [org, enOrg, viOrg] },
          entity: "EmailDispatch",
        },
      });
      await db.verification.deleteMany({
        where: { identifier: `reset_pwd_${user}@example.invalid` },
      });
      await db.user.deleteMany({ where: { id: user } });
      await db.organization.deleteMany({
        where: { id: { in: [org, enOrg, viOrg] } },
      });
    },
  };
}
