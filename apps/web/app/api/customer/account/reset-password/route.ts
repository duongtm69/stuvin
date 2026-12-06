import type { NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { z } from "zod";
import { createPasswordResetIssuer } from "@/lib/password-reset-issuer";
import {
  assertPasswordResetOrigin,
  canonicalPasswordResetOrigin,
  passwordResetRequestSource,
  readPasswordResetRequest,
  resetRequestFailure,
  resetRequestJson,
} from "@/lib/password-reset-request";

export const dynamic = "force-dynamic";
export async function POST(request: NextRequest): Promise<Response> {
  try {
    assertPasswordResetOrigin(request);
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user) return resetRequestJson({ error: "Unauthorized" }, 401);
    await readPasswordResetRequest(request, z.object({}).strict(), true);
    const issuer = createPasswordResetIssuer(canonicalPasswordResetOrigin());
    const result = await issuer.request(
      { kind: "ACCOUNT", userId: session.user.id },
      passwordResetRequestSource(request),
    );
    if (result.outcome === "NOT_FOUND")
      return resetRequestJson({ error: "User not found" }, 404);
    return resetRequestJson({
      success: true,
      message: "Hướng dẫn đặt lại mật khẩu đã được yêu cầu.",
    });
  } catch (error) {
    return resetRequestFailure(error);
  }
}
