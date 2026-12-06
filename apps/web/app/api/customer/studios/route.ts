/** Customer studio discovery follows explicit portal grants and tenant RLS. */
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { platformPrisma, withTenantContext } from "@stuvin/db";
import { catalogResponse } from "@/lib/customer-class-catalog";

interface CustomerStudio {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  timezone: string;
  currency: string;
}

export async function GET(request: Request): Promise<Response> {
  if (request.method !== "GET")
    return catalogResponse({ error: "Method not allowed", studios: [] }, 405);
  try {
    const includePurchaseReceipts = new URL(request.url).searchParams.get('purpose') === 'package-purchases';
    const session = await auth.api.getSession({ headers: await headers() });
    const userId = session?.user.id;
    if (
      !userId ||
      !(await platformPrisma.user.findFirst({
        where: { id: userId, disabledAt: null },
        select: { id: true },
      }))
    )
      return catalogResponse({ error: "Unauthorized", studios: [] }, 401);
    const grants = await platformPrisma.customerPortalAccess.findMany({
      where: {
        userId,
        status: "ACTIVE",
        deletedAt: null,
        customerProfile: { status: "ACTIVE", deletedAt: null },
      },
      select: { organizationId: true },
    });
    const pages = await Promise.all(
      [...new Set(grants.map((row) => row.organizationId))].map(
        (organizationId) =>
          withTenantContext(
            organizationId,
            (tx) => tx.$queryRaw<CustomerStudio[]>`
        SELECT o.id,o.name,o.slug,o.logo,o.timezone,o.currency FROM organizations o
        WHERE o.id=${organizationId} AND o."deletedAt" IS NULL
          AND EXISTS(SELECT 1 FROM users u WHERE u.id=${userId} AND u."disabledAt" IS NULL)
          AND EXISTS(SELECT 1 FROM customer_portal_accesses a JOIN customer_profiles c
            ON c.id=a."customerProfileId" AND c."organizationId"=a."organizationId"
            WHERE a."organizationId"=o.id AND a."userId"=${userId} AND a.status='ACTIVE' AND a."deletedAt" IS NULL
              AND c.status='ACTIVE' AND c."deletedAt" IS NULL)
          AND (${includePurchaseReceipts} OR NOT EXISTS(SELECT 1 FROM feature_flags f WHERE f."organizationId"=o.id AND f.key='feature_customer_portal_enabled' AND f.enabled=false))
          AND (NOT ${includePurchaseReceipts} OR EXISTS(SELECT 1 FROM customer_portal_accesses a JOIN customer_profiles c ON c.id=a."customerProfileId" AND c."organizationId"=a."organizationId"
            WHERE a."organizationId"=o.id AND a."userId"=${userId} AND a.status='ACTIVE' AND a."deletedAt" IS NULL AND c."userId"=${userId} AND c.status='ACTIVE' AND c."deletedAt" IS NULL))
      `,
          ),
      ),
    );
    const studios = pages
      .flat()
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return catalogResponse({ success: true, studios });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "UNEXPECTED_ERROR";
    console.error("[Customer Studios] Operation failed", { code });
    return catalogResponse(
      { error: "Không thể tải studio. Vui lòng thử lại.", studios: [] },
      500,
    );
  }
}
