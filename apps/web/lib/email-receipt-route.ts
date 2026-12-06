import type { NextRequest } from "next/server";
import { EmailReceiptService, EmailReceiptError } from "@stuvin/notification";

export function createEmailReceiptRoute(service = new EmailReceiptService()) {
  return async function POST(req: NextRequest): Promise<Response> {
    const reply = (body: unknown, status = 200) =>
      Response.json(body, {
        status,
        headers: {
          "cache-control": "private, no-store",
          "referrer-policy": "no-referrer",
          ...(status === 503 ? { "retry-after": "30" } : {}),
        },
      });
    if (req.nextUrl.search)
      return reply({ error: "EMAIL_RECEIPT_QUERY_NOT_ALLOWED" }, 400);
    if (Number(req.headers.get("content-length")) > 262144)
      return reply({ error: "EMAIL_RECEIPT_TOO_LARGE" }, 413);
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = req.body?.getReader();
    try {
      if (reader) {
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.byteLength;
            if (size > 262144) {
              await reader.cancel();
              return reply({ error: "EMAIL_RECEIPT_TOO_LARGE" }, 413);
            }
            chunks.push(part.value);
          }
        } finally {
          reader.releaseLock();
        }
      }
      const result = await service.handle(Buffer.concat(chunks), {
        id: req.headers.get("svix-id") ?? "",
        timestamp: req.headers.get("svix-timestamp") ?? "",
        signature: req.headers.get("svix-signature") ?? "",
      });
      // A verified event committed to the durable inbox is acknowledged even when correlation must wait.
      return reply(
        { success: true, data: result },
        result.status === "UNMATCHED" ? 202 : 200,
      );
    } catch (error) {
      if (error instanceof EmailReceiptError)
        return reply({ error: error.code }, error.status);
      return reply({ error: "EMAIL_RECEIPT_PROCESSING_FAILED" }, 503);
    }
  };
}
