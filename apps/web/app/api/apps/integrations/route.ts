/**
 * apps/web/app/api/apps/integrations/route.ts
 *
 * GET /api/apps/integrations
 * Permission: active studio membership or verified global platform authority.
 * Returns real dynamic connection statuses for all third-party integrations
 * based on live database configuration (PaymentProviderAccount, OrgMessagingConfig, Organization.settings).
 */

import { type NextRequest } from "next/server";
import { auth, resolvePlatformPermissions } from "@stuvin/auth";
import { withTenantContext } from "@stuvin/db";
import { getTenantContext } from "@/lib/tenant";
import { handleApiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export interface LiveIntegrationStatus {
  status: "CONNECTED" | "AVAILABLE" | "COMING_SOON";
  configuredDetails?: string;
}

function readIntegration(value: unknown) {
  const data =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    connected: data.connected === true,
    email: typeof data.email === "string" ? data.email : "",
    pixelId: typeof data.pixelId === "string" ? data.pixelId : "",
    placeId: typeof data.placeId === "string" ? data.placeId : "",
  };
}

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const headersList = request.headers;
    const session = await auth.api.getSession({ headers: headersList });
    if (!session?.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const tenant = await getTenantContext();
    if (!tenant) {
      return Response.json({ error: "Tenant not found" }, { status: 404 });
    }

    const organizationId = tenant.organizationId;

    // Verify membership
    const membership = await withTenantContext(organizationId, async (tx) => {
      return tx.membership.findFirst({
        where: { userId: session.user.id, organizationId, deletedAt: null },
        select: { id: true },
      });
    });

    if (!membership) {
      const platformAuth = await resolvePlatformPermissions(session.user.id);
      if (!platformAuth?.permissions.includes("*")) {
        return Response.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    // 1. Load SePay / VietQR live configuration
    const sepayAccount = await withTenantContext(organizationId, (tx) =>
      tx.paymentProviderAccount.findFirst({
        where: {
          organizationId,
          provider: "SEPAY",
          isActive: true,
        },
        select: {
          bankCode: true,
          bankAccount: true,
        },
      }),
    );

    // 2. Load Messaging configuration
    const messagingConfig = await withTenantContext(organizationId, (tx) =>
      tx.orgMessagingConfig.findUnique({
        where: { organizationId },
        select: {
          routingStrategy: true,
          telnyxEnabled: true,
          telnyxPhoneNumber: true,
          twilioEnabled: true,
          twilioAccountSid: true,
          twilioPhoneNumber: true,
          androidGwEnabled: true,
          androidGwPhoneNumber: true,
          zaloEnabled: true,
          zaloOaId: true,
        },
      }),
    );

    // 3. Load Org Settings for other integrations (Zoom, Google Calendar, Meta Pixel, etc.)
    const org = await withTenantContext(organizationId, (tx) =>
      tx.organization.findUnique({
        where: { id: organizationId },
        select: { settings: true },
      }),
    );

    const rawSettings = (
      org?.settings && typeof org.settings === "object" ? org.settings : {}
    ) as Record<string, unknown>;
    const integrations = (
      rawSettings.integrations && typeof rawSettings.integrations === "object"
        ? rawSettings.integrations
        : {}
    ) as Record<string, unknown>;
    const zoom = readIntegration(integrations.zoom);
    const googleCalendar = readIntegration(integrations.googleCalendar);
    const metaPixel = readIntegration(integrations.metaPixel);
    const googleReviews = readIntegration(integrations.googleReviews);

    // 4. Read Studio Stripe Connected Merchant configuration (Domain A)
    const financeSettings = (
      rawSettings.finance && typeof rawSettings.finance === "object" && !Array.isArray(rawSettings.finance)
        ? rawSettings.finance
        : {}
    ) as Record<string, unknown>;
    const stripeConnectedAccountId =
      typeof financeSettings.stripeConnectedAccountId === "string" &&
      /^acct_[A-Za-z0-9]+$/.test(financeSettings.stripeConnectedAccountId)
        ? financeSettings.stripeConnectedAccountId
        : null;
    const stripeChargesEnabled = financeSettings.chargesEnabled === true;
    const stripeAccountStatus =
      typeof financeSettings.stripeAccountStatus === "string"
        ? financeSettings.stripeAccountStatus
        : null;

    // Build dynamic status map
    const statuses: Record<string, LiveIntegrationStatus> = {
      stripe: stripeConnectedAccountId
        ? {
            status: "CONNECTED",
            configuredDetails: `${stripeConnectedAccountId} · ${
              stripeAccountStatus === "active" && stripeChargesEnabled
                ? "Active"
                : stripeAccountStatus || "Pending"
            }`,
          }
        : {
            status: "AVAILABLE",
          },

      "sepay-vietqr": sepayAccount
        ? {
            status: "CONNECTED",
            configuredDetails: `Đã kết nối: ${sepayAccount.bankCode || "VietQR"} · ${sepayAccount.bankAccount || "Đang hoạt động"}`,
          }
        : {
            status: "AVAILABLE",
          },

      "zalo-zns": messagingConfig?.zaloEnabled
        ? {
            status: "CONNECTED",
            configuredDetails: messagingConfig.zaloOaId
              ? `Zalo OA ID: ${messagingConfig.zaloOaId}`
              : "Đã kích hoạt Zalo OA",
          }
        : {
            status: "AVAILABLE",
          },

      "android-sms-gateway": messagingConfig?.androidGwEnabled
        ? {
            status: "CONNECTED",
            configuredDetails: messagingConfig.androidGwPhoneNumber
              ? `Số SIM: ${messagingConfig.androidGwPhoneNumber}`
              : "Cổng Android SMS đang kích hoạt",
          }
        : {
            status: "AVAILABLE",
          },

      "telnyx-sms": messagingConfig?.telnyxEnabled
        ? {
            status: "CONNECTED",
            configuredDetails: messagingConfig.telnyxPhoneNumber
              ? `Telnyx: ${messagingConfig.telnyxPhoneNumber}`
              : "Telnyx SMS đã kích hoạt",
          }
        : {
            status: "AVAILABLE",
          },

      "twilio-sms": messagingConfig?.twilioEnabled
        ? {
            status: "CONNECTED",
            configuredDetails: messagingConfig.twilioPhoneNumber
              ? `Twilio: ${messagingConfig.twilioPhoneNumber}`
              : "Twilio SMS đã kích hoạt",
          }
        : {
            status: "AVAILABLE",
          },

      zoom: zoom.connected
        ? {
            status: "CONNECTED",
            configuredDetails: zoom.email
              ? `Zoom: ${zoom.email}`
              : "Đã liên kết Zoom",
          }
        : {
            status: "AVAILABLE",
          },

      "google-calendar": googleCalendar.connected
        ? {
            status: "CONNECTED",
            configuredDetails: googleCalendar.email
              ? `Lịch: ${googleCalendar.email}`
              : "Đã liên kết Google Calendar",
          }
        : {
            status: "AVAILABLE",
          },

      "meta-pixel": metaPixel.pixelId
        ? {
            status: "CONNECTED",
            configuredDetails: `Pixel ID: ${metaPixel.pixelId}`,
          }
        : {
            status: "AVAILABLE",
          },

      "google-reviews": googleReviews.placeId
        ? {
            status: "CONNECTED",
            configuredDetails: `Place ID: ${googleReviews.placeId}`,
          }
        : {
            status: "AVAILABLE",
          },
    };

    return Response.json({
      success: true,
      integrations: statuses,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
