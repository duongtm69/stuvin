import { describe, expect, it } from "vitest";
import { evaluateAccessControl } from "../lib/access-control";
import { resolveApplicationVisibility } from "../lib/config/application-visibility";
import { visibleNavigation } from "../lib/config/navigation-visibility";
import { NAV_ITEMS_V2 } from "../lib/config/navigation-data";

const owner = { permissions: ["*"], planTier: "PRO" };
describe("Studio access from observed permissions and application history", () => {
  it("uses the established free catalog for a studio without activation history", () => {
    expect(resolveApplicationVisibility([])).toEqual({
      "app-classes": true,
      "app-appointments": true,
      "app-pos": true,
      "app-self-checkin": true,
      "app-tuitions": false,
    });
  });
  it("keeps every explicitly deactivated application disabled for an owner", () => {
    const apps = resolveApplicationVisibility([
      { appId: "app-classes", deactivatedAt: new Date() },
      { appId: "app-pos", deactivatedAt: new Date() },
      { appId: "app-appointments", deactivatedAt: new Date() },
      { appId: "app-self-checkin", deactivatedAt: new Date() },
    ]);
    expect(apps).toEqual({
      "app-classes": false,
      "app-pos": false,
      "app-appointments": false,
      "app-self-checkin": false,
      "app-tuitions": false,
    });
    const rows = visibleNavigation(NAV_ITEMS_V2, owner, apps, 0);
    expect(
      rows.some(
        (item) =>
          item.id === "classes" ||
          item.id === "pos" ||
          item.id === "appointments",
      ),
    ).toBe(false);
    expect(rows.some((item) => item.id === "dashboard")).toBe(true);
  });
  it("does not interpret an explicit empty application map as an enable-all grant", () => {
    const rows = visibleNavigation(NAV_ITEMS_V2, owner, {}, 0);
    expect(rows.filter((item) => item.appId)).toEqual([]);
  });
  it("allows the independent Tuitions app to a class or finance reader while preserving all-permission checks elsewhere", () => {
    const requirements = { requiredPermissions: ["class.read", "finance.read"], permissionMode: "any" as const };
    for (const permissions of [["class.read"], ["finance.read"]]) {
      expect(evaluateAccessControl(requirements, { permissions }).accessible).toBe(true);
      const visible = visibleNavigation(NAV_ITEMS_V2, { permissions }, { "app-tuitions": true }, 0);
      expect(visible.some(item => item.id === "tuitions")).toBe(true);
      expect(visible.some(item => item.id === "classes")).toBe(false);
    }
    expect(evaluateAccessControl(requirements, { permissions: [] }).accessible).toBe(false);
    expect(evaluateAccessControl({ requiredPermissions: requirements.requiredPermissions }, { permissions: ["finance.read"] }).accessible).toBe(false);
    expect(visibleNavigation(NAV_ITEMS_V2, { permissions: ["finance.read"] }, { "app-tuitions": false }, 0).some(item => item.id === "tuitions")).toBe(false);
  });
  it("changes only explicitly configured apps and keeps the remaining free catalog", () => {
    expect(
      resolveApplicationVisibility([
        { appId: "app-classes", deactivatedAt: null },
        { appId: "app-pos", deactivatedAt: "2026-10-20T00:00:00Z" },
      ]),
    ).toEqual({
      "app-classes": true,
      "app-pos": false,
      "app-appointments": true,
      "app-self-checkin": true,
      "app-tuitions": false,
    });
  });
  it("uses server action hierarchy, resource aliases and scopes for a custom class manager", () => {
    const context = {
      permissions: ["classes.manage.workspace"],
      planTier: "PRO",
    };
    expect(
      evaluateAccessControl(
        { requiredPermissions: ["class.read", "class.write"] },
        context,
      ).accessible,
    ).toBe(true);
    expect(
      evaluateAccessControl(
        { requiredPermissions: ["class.read", "finance.write"] },
        context,
      ).accessible,
    ).toBe(false);
    const rows = visibleNavigation(
      NAV_ITEMS_V2,
      context,
      { "app-classes": true },
      0,
    );
    expect(rows.some((item) => item.id === "classes")).toBe(true);
    expect(
      rows.some((item) => item.id === "financials" || item.id === "settings"),
    ).toBe(false);
  });
  it("keeps class creation denied for read-only and absent grants while honoring actual administrator grants", () => {
    for (const permissions of [[], ["class.read"], ["finance.write"]]) {
      expect(
        evaluateAccessControl(
          { requiredPermissions: ["class.write"] },
          { permissions },
        ).accessible,
      ).toBe(false);
    }
    expect(
      evaluateAccessControl(
        { requiredPermissions: ["class.write"] },
        { permissions: ["org.admin"] },
      ).accessible,
    ).toBe(true);
    expect(
      evaluateAccessControl(
        { requiredPermissions: ["class.write"], featureFlag: "off" },
        { permissions: ["*"], featureFlags: { off: false } },
      ).accessible,
    ).toBe(false);
  });
});
