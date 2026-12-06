/**
 * apps/web/app/api/messaging-config/email-status/route.ts
 *
 * Reports transactional email configuration readiness without claiming live delivery.
 * Keys are NEVER returned — only configured/not-configured status.
 */

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth, requirePermission } from "@stuvin/auth";
import { requireTenant } from "@/lib/tenant";
import { handleApiError } from "@/lib/api-response";
import { emailPayloadKeys } from "@stuvin/notification";

export async function GET(): Promise<Response> {
  try {
    const { organizationId } = await requireTenant();
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await requirePermission(
      session.user.id,
      organizationId,
      "org.settings.read",
    );

    let keyReady = false;
    try {
      emailPayloadKeys();
      keyReady = true;
    } catch {
      /* Report configuration readiness without returning secrets. */
    }
    const from = process.env.EMAIL_FROM?.trim() || null;
    const configured = Boolean(
      keyReady &&
      from &&
      process.env.RESEND_API_KEY?.trim() &&
      (process.env.EMAIL_PROVIDER ?? "resend").toLowerCase() === "resend",
    );
    return NextResponse.json(
      {
        resend: { configured, from: configured ? from : null },
        brevo: { configured: false, from: null, available: false },
        deliveryVerified: false,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
