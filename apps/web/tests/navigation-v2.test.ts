import { describe, it, expect } from "vitest";
import {
  NAV_ITEMS_V2,
  isRouteActive,
  type NavItemConfig,
} from "../lib/config/navigation";
import { evaluateAccessControl } from "../lib/access-control";
import { visibleNavigation } from "../lib/config/navigation-visibility";
import {
  formatCurrencyAmount,
  formatDateWithPreferences,
  getTerminologyConfig,
} from "@stuvin/organization";

function requiredNavigationItem(
  items: NavItemConfig[] | undefined,
  id: string,
): NavItemConfig {
  const item = items?.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`Required navigation item missing: ${id}`);
  return item;
}

// Standard permissions seeded in seed.ts for roles
const ROLE_PERMISSIONS = {
  OWNER: [
    "student.read",
    "student.write",
    "student.delete",
    "customer.read",
    "customer.write",
    "customer.manage",
    "customer.delete",
    "teacher.read",
    "teacher.write",
    "teacher.delete",
    "class.read",
    "class.write",
    "class.delete",
    "attendance.read",
    "attendance.write",
    "attendance.lock",
    "payroll.view",
    "payroll.process",
    "finance.read",
    "finance.write",
    "finance.refund",
    "org.settings.read",
    "org.settings.write",
    "org.members.manage",
    "audit.read",
    "notification.read",
    "appointment.read",
    "appointment.manage",
    "appointment_resource.manage",
    "pos.read",
    "pos.write",
    "pos.refund",
    "inventory.read",
    "inventory.manage",
    "gift_card.manage",
    "membership.read",
    "membership.write",
    "membership.delete",
    "staff.manage",
    "customer_portal.access",
    "marketing.read",
    "marketing.write",
    "marketing.manage",
    "lead.convert",
    "marketing_consent.manage",
    "community.read",
    "community.write",
    "community.manage",
    "inbox.read",
    "inbox.write",
    "inbox.manage",
  ],
  ADMIN: [
    "student.read",
    "student.write",
    "student.delete",
    "customer.read",
    "customer.write",
    "customer.manage",
    "customer.delete",
    "teacher.read",
    "teacher.write",
    "teacher.delete",
    "class.read",
    "class.write",
    "class.delete",
    "attendance.read",
    "attendance.write",
    "attendance.lock",
    "payroll.view",
    "finance.read",
    "finance.write",
    "finance.refund",
    "audit.read",
    "notification.read",
    "appointment.read",
    "appointment.manage",
    "appointment_resource.manage",
    "pos.read",
    "pos.write",
    "pos.refund",
    "inventory.read",
    "inventory.manage",
    "gift_card.manage",
    "membership.read",
    "membership.write",
    "staff.manage",
    "customer_portal.access",
    "marketing.read",
    "marketing.write",
    "marketing.manage",
    "lead.convert",
    "marketing_consent.manage",
    "community.read",
    "community.write",
    "community.manage",
    "inbox.read",
    "inbox.write",
    "inbox.manage",
  ],
  TEACHER: [
    "student.read",
    "class.read",
    "attendance.read",
    "attendance.write",
  ],
  RECEPTIONIST: [
    "student.read",
    "student.write",
    "class.read",
    "class.write",
    "attendance.read",
    "appointment.read",
    "appointment.manage",
    "pos.read",
    "pos.write",
    "inventory.read",
    "gift_card.manage",
    "customer_portal.access",
    "marketing.read",
    "marketing.write",
    "lead.convert",
    "marketing_consent.manage",
  ],
};

describe("STUVIN Navigation V2 Quality Gates & Access Control", () => {
  describe("Shared desktop/mobile visibility", () => {
    it("hides completed onboarding and every inactive nested app", () => {
      const rows = visibleNavigation(
        NAV_ITEMS_V2,
        { permissions: ["*"], isOwnerOrAdmin: true, planTier: "PRO" },
        { "app-classes": true },
        0,
      );
      expect(rows.some((item) => item.id === "onboarding")).toBe(false);
      expect(rows.some((item) => item.id === "appointments")).toBe(false);
      expect(
        rows
          .find((item) => item.id === "classes")
          ?.children?.some((item) => item.id === "classes-checkin"),
      ).toBe(false);
      expect(
        rows
          .find((item) => item.id === "classes")
          ?.children?.some((item) => item.id === "classes-schedule"),
      ).toBe(true);
    });
    it("applies child permissions, flags and entitlements without mutating the canonical configuration", () => {
      const tree = [
        {
          id: "parent",
          labelKey: "parent",
          route: "/parent",
          requiredPermissions: ["class.read"],
          children: [
            { id: "allowed", labelKey: "allowed", route: "/allowed" },
            {
              id: "denied",
              labelKey: "denied",
              route: "/denied",
              requiredPermissions: ["finance.read"],
            },
            {
              id: "off",
              labelKey: "off",
              route: "/off",
              featureFlag: "feature_off",
            },
            {
              id: "premium",
              labelKey: "premium",
              route: "/premium",
              entitlement: "paid",
            },
          ],
        },
      ];
      const rows = visibleNavigation(
        tree,
        {
          permissions: ["class.read"],
          featureFlags: { feature_off: false },
          entitlements: [],
        },
        {},
        undefined,
      );
      expect(rows[0]?.children?.map((item) => item.id)).toEqual(["allowed"]);
      expect(tree[0]?.children).toHaveLength(4);
      expect(
        visibleNavigation(tree, { permissions: [] }, {}, undefined),
      ).toEqual([]);
    });
    it("does not invent onboarding badge counts from missing observations", () => {
      const items = visibleNavigation(
        NAV_ITEMS_V2,
        { permissions: ["org.settings.read"] },
        {},
        undefined,
      );
      expect(items.some((item) => item.id === "onboarding")).toBe(true);
      expect(
        items.find((item) => item.id === "onboarding")?.badge,
      ).toBeUndefined();
      expect(
        visibleNavigation(
          NAV_ITEMS_V2,
          { permissions: ["org.settings.read"] },
          {},
          2,
        ).find((item) => item.id === "onboarding")?.badge?.value,
      ).toBe(2);
      expect(
        visibleNavigation(
          NAV_ITEMS_V2,
          { permissions: ["class.read"] },
          { "app-classes": true },
          undefined,
        ).some((item) => item.id === "settings"),
      ).toBe(false);
    });
  });
  describe("1. Role-Based Navigation Access Matrix", () => {
    it("OWNER should access all core navigation items when feature flags are enabled", () => {
      const allEnabledFlags = {
        feature_inbox_enabled: true,
        feature_pos_enabled: true,
        feature_appointments_enabled: true,
        feature_memberships_enabled: true,
        feature_marketing_enabled: true,
        feature_community_enabled: true,
        feature_analytics_enabled: true,
        feature_apps_enabled: true,
        feature_customer_portal_enabled: true,
      };

      const accessibleItems = NAV_ITEMS_V2.filter((item) => {
        return evaluateAccessControl(
          {
            requiredPermissions: item.requiredPermissions,
            featureFlag: item.featureFlag,
            entitlement: item.entitlement,
          },
          {
            permissions: ROLE_PERMISSIONS.OWNER,
            featureFlags: allEnabledFlags,
            planTier: "ENTERPRISE",
          },
        ).accessible;
      });

      expect(accessibleItems.length).toBe(NAV_ITEMS_V2.length);
    });

    it("TEACHER role should only access Classes and Dashboard items by default", () => {
      const accessibleItems = NAV_ITEMS_V2.filter((item) => {
        return evaluateAccessControl(
          {
            requiredPermissions: item.requiredPermissions,
            featureFlag: item.featureFlag,
            entitlement: item.entitlement,
          },
          {
            permissions: ROLE_PERMISSIONS.TEACHER,
            featureFlags: {},
            planTier: "FREE",
          },
        ).accessible;
      });

      const routeIds = accessibleItems.map((i) => i.id);
      expect(routeIds).toContain("dashboard");
      expect(routeIds).toContain("classes");
      expect(routeIds).not.toContain("financials");
      expect(routeIds).not.toContain("settings");
    });

    it("RECEPTIONIST role should access Classes and Customers but not Financials or Settings", () => {
      const accessibleItems = NAV_ITEMS_V2.filter((item) => {
        return evaluateAccessControl(
          {
            requiredPermissions: item.requiredPermissions,
            featureFlag: item.featureFlag,
            entitlement: item.entitlement,
          },
          {
            permissions: ROLE_PERMISSIONS.RECEPTIONIST,
            featureFlags: {},
            planTier: "FREE",
          },
        ).accessible;
      });

      const routeIds = accessibleItems.map((i) => i.id);
      expect(routeIds).toContain("dashboard");
      expect(routeIds).toContain("classes");
      expect(routeIds).toContain("customers");
      expect(routeIds).not.toContain("financials");
      expect(routeIds).not.toContain("settings");
    });

    it("ADMIN (Operator) role should access operational items but NOT Settings", () => {
      const allEnabledFlags = {
        feature_inbox_enabled: true,
        feature_pos_enabled: true,
        feature_appointments_enabled: true,
        feature_memberships_enabled: true,
        feature_marketing_enabled: true,
        feature_community_enabled: true,
        feature_analytics_enabled: true,
        feature_apps_enabled: true,
        feature_customer_portal_enabled: true,
      };

      const accessibleItems = NAV_ITEMS_V2.filter((item) => {
        return evaluateAccessControl(
          {
            requiredPermissions: item.requiredPermissions,
            featureFlag: item.featureFlag,
            entitlement: item.entitlement,
          },
          {
            permissions: ROLE_PERMISSIONS.ADMIN,
            featureFlags: allEnabledFlags,
            planTier: "ENTERPRISE",
          },
        ).accessible;
      });

      const routeIds = accessibleItems.map((i) => i.id);
      expect(routeIds).toContain("dashboard");
      expect(routeIds).toContain("classes");
      expect(routeIds).toContain("customers");
      expect(routeIds).toContain("pos");
      expect(routeIds).toContain("marketing");
      expect(routeIds).not.toContain("settings");
    });
  });

  describe("2. Feature Flag & Entitlement Separation", () => {
    it("should reject access if feature flag is disabled even if user has permission", () => {
      const result = evaluateAccessControl(
        {
          requiredPermissions: ["finance.read"],
          featureFlag: "feature_pos_enabled",
        },
        {
          permissions: ["finance.read"],
          featureFlags: { feature_pos_enabled: false },
        },
      );
      expect(result.accessible).toBe(false);
      expect(result.reason).toBe("feature_disabled");
    });

    it("should reject access if plan tier is not entitled even if feature flag is enabled", () => {
      const result = evaluateAccessControl(
        {
          requiredPermissions: ["finance.read"],
          featureFlag: "feature_pos_enabled",
          entitlement: "entitlement_pos",
        },
        {
          permissions: ["finance.read"],
          featureFlags: { feature_pos_enabled: true },
          planTier: "FREE", // Free tier not entitled to POS
        },
      );
      expect(result.accessible).toBe(false);
      expect(result.reason).toBe("plan_not_entitled");
    });
  });

  describe("3. Active Route Resolution & Legacy Aliases", () => {
    const classesItem = requiredNavigationItem(NAV_ITEMS_V2, "classes");
    const customersItem = requiredNavigationItem(NAV_ITEMS_V2, "customers");
    const appsItem = requiredNavigationItem(NAV_ITEMS_V2, "apps");
    const appsMarketplaceChild = requiredNavigationItem(
      appsItem.children,
      "apps-marketplace",
    );
    const appsIntegrationsChild = requiredNavigationItem(
      appsItem.children,
      "apps-integrations",
    );
    const posItem = requiredNavigationItem(NAV_ITEMS_V2, "pos");

    it("should resolve /classes as active for Classes item", () => {
      expect(isRouteActive("/classes", classesItem)).toBe(true);
    });

    it("should resolve legacy alias /schedule as active for Classes item", () => {
      expect(isRouteActive("/schedule", classesItem)).toBe(true);
    });

    it("should resolve legacy alias /students as active for Customers item", () => {
      expect(isRouteActive("/students", customersItem)).toBe(true);
    });

    it("should accurately resolve Apps Marketplace vs Integrations submenu active states", () => {
      // Visiting /apps?tab=integrations
      expect(isRouteActive("/apps?tab=integrations", appsItem)).toBe(true);
      expect(
        isRouteActive("/apps?tab=integrations", appsIntegrationsChild),
      ).toBe(true);
      expect(
        isRouteActive("/apps?tab=integrations", appsMarketplaceChild),
      ).toBe(false);

      // Visiting /apps (default marketplace tab)
      expect(isRouteActive("/apps", appsItem)).toBe(true);
      expect(isRouteActive("/apps", appsMarketplaceChild)).toBe(true);
      expect(isRouteActive("/apps", appsIntegrationsChild)).toBe(false);
    });

    it("should accurately resolve POS as direct route without submenus", () => {
      expect(posItem.children).toBeUndefined();
      expect(isRouteActive("/pos", posItem)).toBe(true);
    });

    it("should accurately resolve Appointments, Customers and Marketing submenus", () => {
      const appointmentsItem = requiredNavigationItem(
        NAV_ITEMS_V2,
        "appointments",
      );
      const aptSchedule = requiredNavigationItem(
        appointmentsItem.children,
        "appointments-schedule",
      );
      const aptReservations = requiredNavigationItem(
        appointmentsItem.children,
        "appointments-reservations",
      );
      const aptRequests = requiredNavigationItem(
        appointmentsItem.children,
        "appointments-requests",
      );
      const aptServices = requiredNavigationItem(
        appointmentsItem.children,
        "appointments-services",
      );
      const aptBoards = requiredNavigationItem(
        appointmentsItem.children,
        "appointments-boards",
      );

      // /appointments -> Schedule is active, others inactive
      expect(isRouteActive("/appointments", aptSchedule)).toBe(true);
      expect(isRouteActive("/appointments", aptReservations)).toBe(false);
      expect(isRouteActive("/appointments", aptServices)).toBe(false);

      // /appointments/reservations -> Reservations is active, Schedule is NOT active
      expect(
        isRouteActive("/appointments/reservations", appointmentsItem),
      ).toBe(true);
      expect(isRouteActive("/appointments/reservations", aptReservations)).toBe(
        true,
      );
      expect(isRouteActive("/appointments/reservations", aptSchedule)).toBe(
        false,
      );
      expect(isRouteActive("/appointments/reservations", aptRequests)).toBe(
        false,
      );

      // /appointments/requests -> Requests is active, Schedule is NOT active
      expect(isRouteActive("/appointments/requests", aptRequests)).toBe(true);
      expect(isRouteActive("/appointments/requests", aptSchedule)).toBe(false);

      // /appointments/services -> Services is active, Schedule is NOT active
      expect(isRouteActive("/appointments/services", aptServices)).toBe(true);
      expect(isRouteActive("/appointments/services", aptSchedule)).toBe(false);

      // /appointments/boards -> Boards is active, Schedule is NOT active
      expect(isRouteActive("/appointments/boards", aptBoards)).toBe(true);
      expect(isRouteActive("/appointments/boards", aptSchedule)).toBe(false);

      // Legacy query params support
      expect(isRouteActive("/appointments?tab=services", aptServices)).toBe(
        true,
      );
      expect(isRouteActive("/appointments?tab=services", aptSchedule)).toBe(
        false,
      );

      const marketingItem = requiredNavigationItem(NAV_ITEMS_V2, "marketing");
      const mktLeads = requiredNavigationItem(
        marketingItem.children,
        "marketing-leads",
      );
      const mktWebchat = requiredNavigationItem(
        marketingItem.children,
        "marketing-webchat",
      );

      expect(isRouteActive("/marketing/leads", mktLeads)).toBe(true);
      expect(isRouteActive("/marketing/leads", mktWebchat)).toBe(false);
      expect(isRouteActive("/marketing?tab=webchat", mktWebchat)).toBe(true);
      expect(isRouteActive("/marketing?tab=webchat", mktLeads)).toBe(false);

      // Compensation / Payroll submenus
      const teamItem = requiredNavigationItem(NAV_ITEMS_V2, "team");
      const teamPayroll = requiredNavigationItem(
        teamItem.children,
        "team-payroll",
      );
      const teamHours = requiredNavigationItem(teamItem.children, "team-hours");
      const teamPayRates = requiredNavigationItem(
        teamItem.children,
        "team-pay-rates",
      );
      const teamHourlyRates = requiredNavigationItem(
        teamItem.children,
        "team-hourly-rates",
      );

      expect(isRouteActive("/payroll", teamPayroll)).toBe(true);
      expect(isRouteActive("/payroll", teamHours)).toBe(false);

      expect(isRouteActive("/payroll/hours", teamHours)).toBe(true);
      expect(isRouteActive("/payroll/hours", teamPayroll)).toBe(false);
      expect(isRouteActive("/payroll?tab=hours", teamHours)).toBe(true);

      expect(isRouteActive("/payroll/pay-rates", teamPayRates)).toBe(true);
      expect(isRouteActive("/payroll/pay-rates", teamPayroll)).toBe(false);
      expect(isRouteActive("/payroll?tab=pay-rates", teamPayRates)).toBe(true);

      expect(isRouteActive("/payroll/hourly-rates", teamHourlyRates)).toBe(
        true,
      );
      expect(isRouteActive("/payroll/hourly-rates", teamPayroll)).toBe(false);
      expect(isRouteActive("/payroll?tab=hourly-rates", teamHourlyRates)).toBe(
        true,
      );
    });
  });

  describe("4. Organization Preferences & Formatter Integration", () => {
    it("should format currency dynamically using org preferences", () => {
      const vndFormatted = formatCurrencyAmount(150000, {
        currency: "VND",
        locale: "vi-VN",
      });
      expect(vndFormatted).toMatch(/150/);

      const usdFormatted = formatCurrencyAmount(50, {
        currency: "USD",
        locale: "en-US",
      });
      expect(usdFormatted).toContain("$50.00");
    });

    it("should format dates dynamically without hardcoded Vietnam assumptions", () => {
      const date = new Date("2026-08-12T14:00:00Z");
      const formattedDate = formatDateWithPreferences(date, {
        timezone: "America/New_York",
        locale: "en-US",
      });
      expect(formattedDate).toBeDefined();
    });

    it("should return correct terminology configuration for yoga center preset", () => {
      const yogaTerms = getTerminologyConfig("yoga_center");
      expect(yogaTerms.classLabel).toBe("Session");
      expect(yogaTerms.teacherLabel).toBe("Instructor");
      expect(yogaTerms.studentLabel).toBe("Practitioner");
    });
  });

  describe("5. Navigation Dictionary Completeness (i18n vi & en)", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const viDictionary = require("../dictionaries/vi.json");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const enDictionary = require("../dictionaries/en.json");

    function getNestedValue(
      obj: Record<string, unknown>,
      path: string,
    ): string | undefined {
      const parts = path.split(".");
      let curr: unknown = obj;
      for (const part of parts) {
        if (curr === undefined || curr === null || typeof curr !== "object")
          return undefined;
        curr = (curr as Record<string, unknown>)[part];
      }
      return typeof curr === "string" ? curr : undefined;
    }

    function collectAllLabelKeys(items: typeof NAV_ITEMS_V2): string[] {
      const keys: string[] = [];
      for (const item of items) {
        keys.push(item.labelKey);
        if (item.children) {
          keys.push(...collectAllLabelKeys(item.children));
        }
      }
      return keys;
    }

    it("every NAV_ITEMS_V2 item and child has a defined translation in vi.json", () => {
      const labelKeys = collectAllLabelKeys(NAV_ITEMS_V2);
      for (const key of labelKeys) {
        const val = getNestedValue(viDictionary.navigation, key);
        expect(val, `Missing navigation.${key} in vi.json`).toBeDefined();
        expect(typeof val).toBe("string");
        expect(val!.length).toBeGreaterThan(0);
      }
    });

    it("every NAV_ITEMS_V2 item and child has a defined translation in en.json", () => {
      const labelKeys = collectAllLabelKeys(NAV_ITEMS_V2);
      for (const key of labelKeys) {
        const val = getNestedValue(enDictionary.navigation, key);
        expect(val, `Missing navigation.${key} in en.json`).toBeDefined();
        expect(typeof val).toBe("string");
        expect(val!.length).toBeGreaterThan(0);
      }
    });
  });
});
