import { type NextRequest } from "next/server";
import { PasswordResetError, resetPasswordWithToken } from "@stuvin/auth";
import { z } from "zod";

export const dynamic = "force-dynamic";

const inputSchema = z
  .object({
    email: z.string().trim().min(1).max(254),
    token: z.string().max(200),
    newPassword: z.string().min(8).max(72),
  })
  .strict();

export async function POST(request: NextRequest): Promise<Response> {
  const response = await reset(request);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

async function reset(request: NextRequest): Promise<Response> {
  try {
    const origin = request.headers.get("origin"),
      site = request.headers.get("sec-fetch-site");
    if (
      (origin && origin !== request.nextUrl.origin && origin !== "stuvin://") ||
      (!origin && (site === "cross-site" || site === "same-site"))
    ) {
      return Response.json(
        { error: "Origin is not allowed", code: "PERMISSION_DENIED" },
        { status: 403 },
      );
    }
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192)
      return Response.json(
        { error: "Request is too large", code: "INVALID_REQUEST" },
        { status: 413 },
      );
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return Response.json(
        { error: "Invalid JSON", code: "INVALID_REQUEST" },
        { status: 400 },
      );
    }
    const parsed = inputSchema.safeParse(body);
    if (!parsed.success)
      return Response.json(
        {
          error: "Email, mã xác thực hoặc mật khẩu không hợp lệ.",
          code: "INVALID_REQUEST",
        },
        { status: 400 },
      );
    await resetPasswordWithToken(parsed.data);
    return Response.json({
      success: true,
      message:
        "Mật khẩu đã được cập nhật thành công. Vui lòng đăng nhập với mật khẩu mới.",
    });
  } catch (error: unknown) {
    if (error instanceof PasswordResetError)
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    // Reset credentials, SQL parameters and password bodies must never be logged or echoed.
    console.error("[PasswordReset] Transaction failed", {
      type: error instanceof Error ? error.name : "UnknownError",
    });
    return Response.json(
      {
        error: "Không thể đặt lại mật khẩu. Vui lòng thử lại.",
        code: "RESET_FAILED",
      },
      { status: 500 },
    );
  }
}
