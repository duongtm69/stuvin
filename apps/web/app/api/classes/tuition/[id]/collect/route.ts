import { hasSameRequestOrigin } from '@/lib/request-origin'
import { type NextRequest } from "next/server";
import { z } from "zod";
import { auth, requirePermission } from "@stuvin/auth";
import {
  TuitionCollectionService,
  TuitionCollectionError,
} from "@stuvin/finance";
import { handleApiError } from "@/lib/api-response";
import { requireTenant } from "@/lib/tenant";

const inputSchema = z
  .object({
    invoiceId: z.string().min(1).max(200),
    amount: z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    paymentMethod: z.enum(["CASH", "BANK_TRANSFER_MANUAL"]),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
    commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
    confirmed: z.literal(true),
  })
  .strict();
const privateHeaders = { "Cache-Control": "private, no-store" };
type Params = { params: Promise<{ id: string }> };
async function authorize(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session?.user) throw new Error("Unauthorized");
  const tenant = await requireTenant();
  await requirePermission(
    session.user.id,
    tenant.organizationId,
    "finance.write",
  );
  return { actorId: session.user.id, organizationId: tenant.organizationId };
}
function failure(error: unknown) {
  if (error instanceof TuitionCollectionError)
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: privateHeaders },
    );
  const response = handleApiError(error);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { organizationId } = await authorize(req);
    const { id } = await params;
    return Response.json(
      await new TuitionCollectionService().quote(organizationId, id),
      { headers: privateHeaders },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req: NextRequest, { params }: Params) {
  try {
    if (!hasSameRequestOrigin(req))
      return Response.json(
        { error: "Yêu cầu không hợp lệ.", code: "ORIGIN_FORBIDDEN" },
        { status: 403, headers: privateHeaders },
      );
    const { actorId, organizationId } = await authorize(req);
    const { id } = await params;
    const reader = req.body?.getReader();
    if (!reader)
      return Response.json(
        { error: "Thiếu thông tin xác nhận thu tiền." },
        { status: 400, headers: privateHeaders },
      );
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 8192) {
          await reader.cancel();
          return Response.json(
            { error: "Yêu cầu quá lớn." },
            { status: 413, headers: privateHeaders },
          );
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return Response.json(
        { error: "Thông tin thu tiền không hợp lệ." },
        { status: 400, headers: privateHeaders },
      );
    }
    const input = inputSchema.parse(parsed);
    return Response.json(
      await new TuitionCollectionService().collect(
        organizationId,
        actorId,
        id,
        input,
      ),
      { headers: privateHeaders },
    );
  } catch (error) {
    return failure(error);
  }
}
