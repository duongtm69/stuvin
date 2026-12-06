import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ResetIssuanceError } from "@/lib/password-reset-issuer";

export function canonicalPasswordResetOrigin(
  env: NodeJS.ProcessEnv = process.env,
): string {
  try {
    const url = new URL(env.BETTER_AUTH_URL || env.NEXT_PUBLIC_APP_URL || "");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" &&
          local &&
          (env.NODE_ENV !== "production" || env.ALLOW_LOCAL_DATABASE === "true")
        ))
    )
      throw new Error("Invalid origin");
    return url.origin;
  } catch {
    throw new ResetIssuanceError("RESET_ORIGIN_NOT_CONFIGURED", 503);
  }
}

export function assertPasswordResetOrigin(req: NextRequest): void {
  if (req.nextUrl.search)
    throw new ResetIssuanceError("RESET_REQUEST_INVALID", 400);
  const origin = req.headers.get("origin"),
    site = req.headers.get("sec-fetch-site");
  if (
    (origin && origin !== req.nextUrl.origin && origin !== "stuvin://") ||
    (!origin && (site === "cross-site" || site === "same-site"))
  ) {
    throw new ResetIssuanceError("RESET_ORIGIN_FORBIDDEN", 403);
  }
}

/** Only the ingress's authenticated, overwritten address may select a source bucket. */
export function passwordResetRequestSource(
  req: NextRequest,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const secret = env.AUTH_TRUSTED_PROXY_SECRET || "";
  const received = req.headers.get("x-stuvin-proxy-secret") || "";
  const ip = req.headers.get("x-stuvin-client-ip") || "";
  if (received || ip) {
    if (
      !/^[a-f0-9]{64}$/i.test(secret) ||
      !/^[a-f0-9]{64}$/i.test(received) ||
      !timingSafeEqual(Buffer.from(received), Buffer.from(secret)) ||
      !isIP(ip)
    ) {
      throw new ResetIssuanceError("RESET_SOURCE_FORBIDDEN", 403);
    }
    return `ingress:${isIP(ip) === 6 ? new URL(`http://[${ip}]/`).hostname.toLowerCase() : ip}`;
  }
  const origin = new URL(canonicalPasswordResetOrigin(env));
  if (
    ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) &&
    (env.NODE_ENV !== "production" || env.ALLOW_LOCAL_DATABASE === "true")
  )
    return "local-unattributed";
  throw new ResetIssuanceError("RESET_TRUSTED_SOURCE_REQUIRED", 503);
}

export async function readPasswordResetRequest<T>(
  req: NextRequest,
  schema: z.ZodType<T>,
  allowEmpty = false,
): Promise<T> {
  const reader = req.body?.getReader();
  if (!reader && allowEmpty) return schema.parse({});
  if (!reader) throw new ResetIssuanceError("RESET_REQUEST_INVALID", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        throw new ResetIssuanceError("RESET_REQUEST_TOO_LARGE", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return schema.parse(
      size === 0 && allowEmpty
        ? {}
        : JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
  } catch {
    throw new ResetIssuanceError("RESET_REQUEST_INVALID", 400);
  }
}

export function resetRequestJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
export function resetRequestFailure(error: unknown): Response {
  const forbidden = error instanceof Error && error.name === "ForbiddenError";
  const messages: Record<string, string> = {
    RESET_RATE_LIMITED: "Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.",
    RESET_IDENTITY_BUSY: "Thông tin nhân sự đang được thay đổi. Vui lòng đọc lại trước khi thử lại.",
    RESET_PROVIDER_NOT_CONFIGURED: "Dịch vụ email chưa được cấu hình để gửi hướng dẫn đặt lại mật khẩu.",
    RESET_REQUEST_INVALID: "Thông tin yêu cầu không hợp lệ.",
    RESET_REQUEST_TOO_LARGE: "Yêu cầu quá lớn.",
  };
  const status =
    error instanceof ResetIssuanceError ? error.status : forbidden ? 403 : 503;
  const code =
    error instanceof ResetIssuanceError
      ? error.code
      : forbidden
        ? "RESET_FORBIDDEN"
        : "RESET_REQUEST_UNAVAILABLE";
  console.warn("[PasswordResetRequest] Request failed", {
    type: error instanceof Error ? error.name : "UnknownError",
    code,
  });
  const response = resetRequestJson(
    {
      error:
        messages[code] ||
        "Không thể xử lý yêu cầu đặt lại mật khẩu. Vui lòng thử lại.",
      code,
    },
    status,
  );
  if (status === 429) response.headers.set("Retry-After", "600");
  return response;
}
