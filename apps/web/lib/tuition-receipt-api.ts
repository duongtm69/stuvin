import { hasSameRequestOrigin } from './request-origin'
import { type NextRequest } from "next/server";
import { auth } from "@stuvin/auth";
import { EmailJournalError } from "@stuvin/notification";
import { requireTenant } from "./tenant";
import { handleApiError } from "./api-response";
import { type EmailDeliveryRuntime } from "./email-delivery-service";
import {
  queueTuitionReceipt,
  TuitionReceiptError,
} from "./tuition-receipt-service";

const privateHeaders = { "Cache-Control": "private, no-store" };
export function createTuitionReceiptRoute(
  runtimeFactory?: () => EmailDeliveryRuntime,
) {
  return async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) {
    try {
      if (!hasSameRequestOrigin(req))
        return Response.json(
          { error: "Yêu cầu không hợp lệ.", code: "ORIGIN_FORBIDDEN" },
          { status: 403, headers: privateHeaders },
        );
      const session = await auth.api.getSession({ headers: req.headers });
      if (!session?.user)
        return Response.json(
          { error: "Unauthorized" },
          { status: 401, headers: privateHeaders },
        );
      const tenant = await requireTenant();
      const { id } = await params;
      const result = await queueTuitionReceipt(
        tenant.organizationId,
        session.user.id,
        id,
        runtimeFactory,
      );
      return Response.json(result, {
        status:
          result.status === "PENDING" || result.status === "PROCESSING"
            ? 202
            : 200,
        headers: privateHeaders,
      });
    } catch (error) {
      if (error instanceof TuitionReceiptError)
        return Response.json(
          { error: error.message, code: error.code },
          { status: error.status, headers: privateHeaders },
        );
      if (error instanceof EmailJournalError)
        return Response.json(
          {
            error:
              "Chưa thể tạo yêu cầu email. Vui lòng kiểm tra cấu hình gửi thư.",
            code: error.code,
          },
          {
            status: error.code === "EMAIL_COMMAND_CONFLICT" ? 409 : 503,
            headers: privateHeaders,
          },
        );
      const response = handleApiError(error);
      response.headers.set("Cache-Control", privateHeaders["Cache-Control"]);
      return response;
    }
  };
}
