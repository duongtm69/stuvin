import { getTenantContext } from "@/lib/tenant";
import { redirect } from "next/navigation";
import { AppShellClient } from "./app-shell-client";
import { auth } from "@stuvin/auth";
import { withTenantContext, platformPrisma } from "@stuvin/db";
import { headers } from "next/headers";
import { getUserPermissions } from "@stuvin/auth";
import { NAV_ITEMS_V2, isRouteActive } from "@/lib/config/navigation-data";
import { evaluateAccessControl } from "@/lib/access-control";
import { resolveApplicationVisibility } from "@/lib/config/application-visibility";
import { ImpersonateBanner } from "@/components/impersonate-banner";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // 1. Require tenant context (set by middleware from subdomain)
  const tenant = await getTenantContext();
  if (!tenant) {
    redirect("/login");
  }

  // 2. Require authenticated session (Better Auth httpOnly cookie)
  const headersList = await headers();
  const session = await auth.api.getSession({ headers: headersList });
  if (!session?.user) {
    const invokePath = headersList.get("x-invoke-path") || "/dashboard";
    redirect(`/login?returnUrl=${encodeURIComponent(invokePath)}`);
  }

  const userId = session.user.id;

  // 3. Verify user has active membership in THIS org (server-side with tenant context for RLS)
  const membershipsInOrg = await withTenantContext(
    tenant.organizationId,
    async (tx) => {
      return tx.membership.findMany({
        where: {
          userId,
          organizationId: tenant.organizationId,
          deletedAt: null,
        },
        select: { id: true, role: true },
      });
    },
  ).catch(() => {
    return platformPrisma.membership.findMany({
      where: {
        userId,
        organizationId: tenant.organizationId,
        deletedAt: null,
      },
      select: { id: true, role: true },
    });
  });

  if (membershipsInOrg.length === 0) {
    // Authenticated but not a member of this org
    redirect("/unauthorized");
  }

  // Pure student (with no host roles in this org) gets redirected to customer feed
  const hasHostRole = membershipsInOrg.some(
    (m) => (m.role as string) !== "STUDENT_GUARDIAN",
  );
  const invokePath = headersList.get("x-invoke-path") || "/";
  if (!hasHostRole && (invokePath === "/" || invokePath === "/dashboard")) {
    redirect("/customer/feed");
  }

  // 3.5. Enforce Studio Suspension / Lifecycle Restriction
  const subStatus = (tenant.subscriptionStatus || "ACTIVE").toUpperCase();
  if (
    subStatus === "SUSPENDED" ||
    subStatus === "CANCELLED" ||
    subStatus === "TRIAL_EXPIRED"
  ) {
    const isAllowedSuspendedPath =
      invokePath === "/billing" ||
      invokePath.startsWith("/billing/") ||
      invokePath === "/settings/data-export" ||
      invokePath.startsWith("/settings/data-export/") ||
      invokePath === "/settings/billing" ||
      invokePath.startsWith("/settings/billing/");
    if (!isAllowedSuspendedPath) {
      redirect("/billing");
    }
  }

  // 4. Load user's ALL active memberships for org switcher (DB-verified across orgs)
  const allMemberships = await platformPrisma.membership.findMany({
    where: {
      userId,
      deletedAt: null,
    },
    select: {
      organization: {
        select: {
          slug: true,
          name: true,
        },
      },
    },
  });

  const userOrgs = allMemberships.map((m) => ({
    slug: m.organization.slug,
    name: m.organization.name,
  }));

  // 5. Load permissions for this user in this org
  const permissionKeys = await getUserPermissions(
    userId,
    tenant.organizationId,
  );

  // 6. Enforce Route Access (Feature Flags, Entitlements, Permissions)
  const [featureFlagsRecord, activeAppsList, orgRecord] = await Promise.all([
    platformPrisma.featureFlag.findMany({
      where: { organizationId: tenant.organizationId },
      select: { key: true, enabled: true },
    }),
    platformPrisma.appActivation.findMany({
      where: { organizationId: tenant.organizationId },
      select: { appId: true, deactivatedAt: true },
    }),
    platformPrisma.organization.findUnique({
      where: { id: tenant.organizationId },
      select: {
        timezone: true,
        currency: true,
        name: true,
        logo: true,
        settings: true,
        onboardingCompleted: true,
        planTier: true,
      },
    }),
  ]);

  const featureFlags = Object.fromEntries(
    featureFlagsRecord.map((f) => [f.key, f.enabled]),
  );

  const effectiveActiveApps = resolveApplicationVisibility(activeAppsList);

  const effectivePlanTier = orgRecord?.planTier || tenant.planTier;

  const allNavItems = NAV_ITEMS_V2.flatMap((item) => [
    item,
    ...(item.children || []),
  ]);
  const activeNavItem = allNavItems.find((item) =>
    isRouteActive(invokePath, item),
  );

  if (activeNavItem) {
    // Check app activation gate first (deactivated app → redirect to dashboard)
    if (activeNavItem.appId && !effectiveActiveApps[activeNavItem.appId]) {
      redirect("/dashboard");
    }

    const isOwner =
      permissionKeys.includes("*") || permissionKeys.includes("org.admin");
    const access = evaluateAccessControl(activeNavItem, {
      permissions: permissionKeys,
      featureFlags,
      planTier: effectivePlanTier,
      isOwnerOrAdmin: isOwner,
      subscriptionStatus: tenant.subscriptionStatus,
    });

    if (!access.accessible) {
      redirect("/dashboard");
    }
  }

  // 7. Load real-time badge counts for Onboarding steps & Inbox
  const [
    invoicesCount,
    membershipsCount,
    teachersCount,
    payConfigsCount,
    locationsCount,
    templatesCount,
    openConversations,
  ] = await Promise.all([
    platformPrisma.invoice
      .count({ where: { organizationId: tenant.organizationId } })
      .catch(() => 0),
    platformPrisma.membership
      .count({
        where: { organizationId: tenant.organizationId, deletedAt: null },
      })
      .catch(() => 1),
    platformPrisma.instructorProfile
      .count({
        where: { organizationId: tenant.organizationId, deletedAt: null },
      })
      .catch(() => 0),
    platformPrisma.payRate
      .count({
        where: { organizationId: tenant.organizationId, deletedAt: null },
      })
      .catch(() => 0),
    platformPrisma.location
      .count({
        where: { organizationId: tenant.organizationId, deletedAt: null },
      })
      .catch(() => 0),
    platformPrisma.marketingTemplate
      .count({
        where: { organizationId: tenant.organizationId, deletedAt: null },
      })
      .catch(() => 0),
    platformPrisma.inboxConversation.findMany({
      where: {
        organizationId: tenant.organizationId,
        status: "OPEN",
        deletedAt: null,
      },
      select: {
        id: true,
        latestMessageAt: true,
        readCursors: {
          where: { actorUserId: userId },
          select: { lastReadAt: true },
        },
        messages: {
          orderBy: { receivedAt: "desc" },
          take: 1,
          select: { direction: true },
        },
      },
    }),
  ]);

  const orgSettings = (
    orgRecord?.settings && typeof orgRecord.settings === "object"
      ? orgRecord.settings
      : {}
  ) as Record<string, unknown>;
  const manualCompleted: string[] = Array.isArray(
    orgSettings.onboardingCompleted,
  )
    ? (orgSettings.onboardingCompleted as string[])
    : [];

  const integrations = (
    typeof orgSettings.integrations === "object" &&
    orgSettings.integrations !== null
      ? orgSettings.integrations
      : {}
  ) as Record<string, unknown>;
  const brand = (
    typeof orgSettings.brand === "object" && orgSettings.brand !== null
      ? orgSettings.brand
      : {}
  ) as Record<string, unknown>;
  const policies = (
    typeof orgSettings.policies === "object" && orgSettings.policies !== null
      ? orgSettings.policies
      : {}
  ) as Record<string, unknown>;

  const autoDetected: Record<string, boolean> = {
    "general-setup": Boolean(
      orgRecord?.timezone && orgRecord?.currency && orgRecord?.name,
    ),
    "setup-payments": invoicesCount > 0 || Boolean(orgSettings.payments),
    "staff-accounts": membershipsCount > 1 || teachersCount > 0,
    "connecting-zoom": Boolean(integrations.zoom),
    "tax-settings": Boolean(orgSettings.taxes),
    "setting-branding": Boolean(orgRecord?.logo || brand.primaryColor),
    "pay-rates": payConfigsCount > 0,
    "creating-locations": locationsCount > 0,
    "transactional-templates":
      templatesCount > 0 || Boolean(orgSettings.templates),
    "custom-fields": Boolean(orgSettings.customFields),
    "digital-waivers": Boolean(policies.waiver),
    "booking-widget": Boolean(orgSettings.embeds),
  };

  const completedSet = new Set<string>([...manualCompleted]);
  Object.entries(autoDetected).forEach(([key, isDone]) => {
    if (isDone) completedSet.add(key);
  });

  const totalOnboardingSteps = 12;
  const onboardingRemainingCount = orgRecord?.onboardingCompleted
    ? 0
    : Math.max(0, totalOnboardingSteps - completedSet.size);

  const inboxUnreadCount = (openConversations || []).filter((conv) => {
    if (!conv.latestMessageAt) return false;
    const cursor = conv.readCursors?.[0];
    if (!cursor) return true;
    if (conv.latestMessageAt > cursor.lastReadAt) {
      const lastMsg = conv.messages?.[0];
      return lastMsg ? lastMsg.direction === "INBOUND" : false;
    }
    return false;
  }).length;

  return (
    <>
      <ImpersonateBanner />
      <AppShellClient
        organizationId={tenant.organizationId}
        viewerUserId={userId}
        orgName={tenant.name}
        orgSlug={tenant.slug}
        timezone={tenant.timezone}
        permissions={permissionKeys}
        featureFlags={featureFlags}
        activeApps={effectiveActiveApps}
        userOrgs={userOrgs}
        planTier={effectivePlanTier}
        onboardingRemainingCount={onboardingRemainingCount}
        inboxUnreadCount={inboxUnreadCount}
      >
        {children}
      </AppShellClient>
    </>
  );
}
