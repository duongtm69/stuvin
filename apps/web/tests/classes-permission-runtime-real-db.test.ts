import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import { auth, checkPermission } from "@stuvin/auth";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
// Configuration failures must reject before the client shell is rendered.
// The standalone browser cases verify the actual shell and permission controls.
vi.mock("../app/(dashboard)/app-shell-client", () => ({
  AppShellClient: () => null,
}));
import { POST as createClass } from "../app/api/classes/route";
import { GET as tuition } from "../app/api/classes/tuition/route";
import { POST as collect } from "../app/api/classes/tuition/[id]/collect/route";
import { POST as sendReceipt } from "../app/api/classes/tuition/[id]/send-receipt/route";
import DashboardLayout from "../app/(dashboard)/layout";
import { GET as readApps } from "../app/api/apps/route";
import { PATCH as changeApp } from "../app/api/apps/[appId]/route";
import { GET as readIntegrations } from "../app/api/apps/integrations/route";
import { studioScopeHeaders } from "../lib/studio-scope-contract";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Classes authorization with actual cookie, tenant reader, custom role and PostgreSQL app role",
  () => {
    const fixture = customerFixture(),
      foreign = customerFixture(),
      state = fixture.state,
      db = state.db;
    const roleId = `class_reader_${state.organizationId}`;
    async function role(permissions: string[]) {
      await db.organization.update({
        where: { id: state.organizationId },
        data: {
          settings: {
            customRoles: [
              {
                id: roleId,
                name: "STUVIN restricted class reader",
                permissions,
              },
            ],
          },
        },
      });
    }
    const request = (
      path: string,
      organizationId = state.organizationId,
      body?: unknown,
    ) => {
      const headers = new Headers({
        cookie: state.cookie,
        "x-org-id": organizationId,
        origin: "http://localhost:4000",
      });
      return {
        headers,
        value: new NextRequest(`http://localhost:4000${path}`, {
          headers,
          ...(body === undefined
            ? {}
            : { method: "POST", body: JSON.stringify(body) }),
        }),
      };
    };
    beforeAll(async () => {
      await fixture.setup();
      await foreign.setup();
      await db.membership.create({
        data: {
          organizationId: state.organizationId,
          userId: state.userId,
          role: "ADMIN",
          customRoleId: roleId,
        },
      });
    }, 30000);
    beforeEach(async () => {
      await role(["class.read"]);
    });
    afterAll(async () => {
      await fixture.cleanup();
      await foreign.cleanup();
    }, 30000);
    it("denies direct creation and cash collection to a reader without changing class/payment facts", async () => {
      const roster = request("/api/classes/tuition");
      expect(
        (await context.run(roster.headers, () => tuition(roster.value))).status,
      ).toBe(403);
      const create = request("/api/classes", state.organizationId, {});
      expect(
        (await context.run(create.headers, () => createClass(create.value)))
          .status,
      ).toBe(403);
      const cash = request(
        "/api/classes/tuition/missing/collect",
        state.organizationId,
        { paymentMethod: "CASH" },
      );
      expect(
        (
          await context.run(cash.headers, () =>
            collect(cash.value, { params: Promise.resolve({ id: "missing" }) }),
          )
        ).status,
      ).toBe(403);
      const receipt = request(
        "/api/classes/tuition/missing/send-receipt",
        state.organizationId,
        {},
      );
      expect(
        (
          await context.run(receipt.headers, () =>
            sendReceipt(receipt.value, {
              params: Promise.resolve({ id: "missing" }),
            }),
          )
        ).status,
      ).toBe(403);
      expect(
        await db.classSchedule.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(1);
      expect(
        await db.payment.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(0);
    });
    it("honors permission revocation immediately while keeping the same actual session and membership", async () => {
      await role(["class.read", "finance.read"]);
      const read = request("/api/classes/tuition");
      expect(
        (await context.run(read.headers, () => tuition(read.value))).status,
      ).toBe(200);
      await role(["class.read"]);
      expect(
        (await context.run(read.headers, () => tuition(read.value))).status,
      ).toBe(403);
      expect(
        (await auth.api.getSession({ headers: read.headers }))?.user.id,
      ).toBe(state.userId);
      expect(
        await checkPermission(state.userId, state.organizationId, "class.read"),
      ).toBe(true);
      expect(
        await db.membership.count({
          where: {
            organizationId: state.organizationId,
            userId: state.userId,
            deletedAt: null,
          },
        }),
      ).toBe(1);
      const receipt = request(
        "/api/classes/tuition/missing/send-receipt",
        state.organizationId,
        {},
      );
      expect(
        (
          await context.run(receipt.headers, () =>
            sendReceipt(receipt.value, {
              params: Promise.resolve({ id: "missing" }),
            }),
          )
        ).status,
      ).toBe(403);
      expect(
        await db.emailDispatch.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(0);
    });
    it("does not let an authenticated reader select a different studio through tenant context", async () => {
      await role(["class.read", "class.write", "finance.read"]);
      const own = request("/api/classes/tuition");
      expect(
        (await context.run(own.headers, () => tuition(own.value))).status,
      ).toBe(200);
      expect(
        await checkPermission(
          state.userId,
          state.organizationId,
          "class.write",
        ),
      ).toBe(true);
      const read = request(
        "/api/classes/tuition",
        foreign.state.organizationId,
      );
      expect(
        (await context.run(read.headers, () => tuition(read.value))).status,
      ).toBe(403);
      const create = request("/api/classes", foreign.state.organizationId, {});
      expect(
        (await context.run(create.headers, () => createClass(create.value)))
          .status,
      ).toBe(403);
      expect(
        await db.classSchedule.count({
          where: { organizationId: foreign.state.organizationId },
        }),
      ).toBe(1);
    });
    it.each(["activation", "featureFlag"] as const)(
      "fails the dashboard closed when the %s database read fails",
      async (model) => {
        const failure = new Error(
          "STUVIN isolated access configuration read failure",
        );
        const spy =
          model === "activation"
            ? vi
                .spyOn(db.appActivation, "findMany")
                .mockRejectedValueOnce(failure)
            : vi
                .spyOn(db.featureFlag, "findMany")
                .mockRejectedValueOnce(failure);
        try {
          const read = request("/classes?tab=tuition");
          await expect(
            context.run(read.headers, () =>
              DashboardLayout({ children: null }),
            ),
          ).rejects.toBe(failure);
        } finally {
          spy.mockRestore();
        }
      },
    );
    it("rejects a nonmember and a forged impersonation cookie without exposing another studio app or integration metadata", async () => {
      for (const [path, handler] of [
        ["/api/apps", readApps],
        ["/api/apps/integrations", readIntegrations],
      ] as const) {
        for (const forged of [false, true]) {
          const read = request(path, foreign.state.organizationId);
          if (forged) {
            const cookie = `${state.cookie}; x-impersonate-active=true`;
            read.headers.set("cookie", cookie);
            read.value.headers.set("cookie", cookie);
          }
          const response = await context.run(read.headers, () =>
            handler(read.value),
          );
          expect(response.status).toBe(403);
          const payload = await response.json();
          expect(payload).not.toHaveProperty("activeApps");
          expect(payload).not.toHaveProperty("planTier");
          expect(payload).not.toHaveProperty("integrations");
        }
      }
    });
    it("preserves verified platform root access and removes it immediately when the grant is revoked", async () => {
      await db.user.update({
        where: { id: state.userId },
        data: { isSuperAdmin: true },
      });
      try {
        for (const [path, handler] of [
          ["/api/apps", readApps],
          ["/api/apps/integrations", readIntegrations],
        ] as const) {
          const read = request(path, foreign.state.organizationId);
          expect(
            (await context.run(read.headers, () => handler(read.value))).status,
          ).toBe(200);
        }
      } finally {
        await db.user.update({
          where: { id: state.userId },
          data: { isSuperAdmin: false },
        });
      }
      const read = request("/api/apps", foreign.state.organizationId);
      expect(
        (await context.run(read.headers, () => readApps(read.value))).status,
      ).toBe(403);
    });
    it("changes only the selected app on first mutation and preserves the remaining free apps", async () => {
      const read = request("/api/apps");
      async function mutate(appId: string, action: string) {
        const input = request(`/api/apps/${appId}?action=${action}`);
        for (const [name, value] of Object.entries(studioScopeHeaders({ organizationId: state.organizationId, viewerUserId: state.userId }))) input.headers.set(name, value);
        return context.run(input.headers, () =>
          changeApp(
            new NextRequest(input.value.url, {
              method: "PATCH",
              headers: input.headers,
            }),
            { params: Promise.resolve({ appId }) },
          ),
        );
      }
      expect((await mutate("app-pos", "deactivate")).status).toBe(403);
      expect(
        await db.appActivation.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(0);
      await role(["org.settings.write"]);
      try {
        expect((await mutate("app-pos", "deactivate")).status).toBe(200);
        expect(
          await (
            await context.run(read.headers, () => readApps(read.value))
          ).json(),
        ).toMatchObject({
          totalActive: 3,
          activeApps: {
            "app-pos": false,
            "app-classes": true,
            "app-appointments": true,
            "app-self-checkin": true,
          },
        });
        expect((await mutate("app-classes", "activate")).status).toBe(200);
        expect(
          await (
            await context.run(read.headers, () => readApps(read.value))
          ).json(),
        ).toMatchObject({
          totalActive: 3,
          activeApps: { "app-pos": false, "app-appointments": true },
        });
        expect((await mutate("app-pos", "activate")).status).toBe(200);
        expect(
          await (
            await context.run(read.headers, () => readApps(read.value))
          ).json(),
        ).toMatchObject({
          totalActive: 4,
          activeApps: { "app-pos": true },
        });
        expect(
          await db.appActivation.count({
            where: { organizationId: state.organizationId },
          }),
        ).toBe(2);
      } finally {
        await db.appActivation.deleteMany({
          where: { organizationId: state.organizationId },
        });
      }
    });
    it("reports the effective free catalog count and preserves explicit all-off history without writing activations", async () => {
      const read = request("/api/apps");
      const initial = await context.run(read.headers, () =>
        readApps(read.value),
      );
      expect(initial.status).toBe(200);
      expect(await initial.json()).toMatchObject({
        totalActive: 4,
        activeApps: { "app-classes": true, "app-pos": true },
      });
      expect(
        await db.appActivation.count({
          where: { organizationId: state.organizationId },
        }),
      ).toBe(0);
      await db.appActivation.createMany({
        data: [
          "app-classes",
          "app-pos",
          "app-appointments",
          "app-self-checkin",
        ].map((appId) => ({
          organizationId: state.organizationId,
          appId,
          activatedBy: state.userId,
          deactivatedAt: new Date(),
        })),
      });
      try {
        const disabled = await context.run(read.headers, () =>
          readApps(read.value),
        );
        expect(disabled.status).toBe(200);
        expect(await disabled.json()).toMatchObject({
          totalActive: 0,
          activeApps: { "app-classes": false, "app-pos": false },
        });
        expect(
          await db.appActivation.count({
            where: {
              organizationId: state.organizationId,
              deactivatedAt: null,
            },
          }),
        ).toBe(0);
      } finally {
        await db.appActivation.deleteMany({
          where: { organizationId: state.organizationId },
        });
      }
    });
  },
);
