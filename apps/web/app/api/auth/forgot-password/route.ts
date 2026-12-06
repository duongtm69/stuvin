import type { NextRequest } from "next/server";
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
const schema = z.object({ email: z.string().trim().email().max(254) }).strict();
export async function POST(request: NextRequest): Promise<Response> {
  try {
    assertPasswordResetOrigin(request);
    const body = await readPasswordResetRequest(request, schema);
    const issuer = createPasswordResetIssuer(canonicalPasswordResetOrigin());
    await issuer.request(
      { kind: "PUBLIC", email: body.email },
      passwordResetRequestSource(request),
    );
    // This receipt acknowledges the private request, never provider acceptance or delivery.
    return resetRequestJson({
      success: true,
      message:
        "Nếu có tài khoản với email này, vui lòng kiểm tra hộp thư để tiếp tục đặt lại mật khẩu.",
    });
  } catch (error) {
    return resetRequestFailure(error);
  }
}
