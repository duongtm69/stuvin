import { hasSameRequestOrigin } from './request-origin'
import { type NextRequest } from "next/server";
import { ZodError } from "zod";
import {
  auth,
  ForbiddenError,
  getUserPermissions,
  matchesScopedPermission,
  requirePermission,
} from "@stuvin/auth";
import { prisma } from "@stuvin/db";
import {
  TuitionConfigurationError,
  TuitionConfigurationService,
} from "@stuvin/finance";
import { requireTenant } from "./tenant";
import { handleApiError } from "./api-response";
import { resolveApplicationVisibility } from "./config/application-visibility";
import { TUITION_APPLICATION_ID } from "./config/application-catalog";
import { STUDIO_SCOPE_HEADERS } from "./studio-scope-contract";
import {
  TUITION_CONFIGURATION_MAX_BODY_BYTES,
  isDefinitiveTuitionConfigurationRejection,
} from "./tuition-configuration-transport-contract";

const privateHeaders = { "Cache-Control": "private, no-store" };
async function readCommand(req: NextRequest): Promise<unknown> {
  const reader = req.body?.getReader();
  if (!reader)
    throw new TuitionConfigurationError(
      "TUITION_INPUT_INVALID",
      400,
      "Thiếu thông tin cấu hình.",
    );
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > TUITION_CONFIGURATION_MAX_BODY_BYTES) {
        await reader.cancel();
        throw new TuitionConfigurationError(
          "TUITION_BODY_TOO_LARGE",
          413,
          "Cấu hình vượt giới hạn cho phép.",
        );
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TuitionConfigurationError(
      "TUITION_INPUT_INVALID",
      400,
      "Cấu hình không hợp lệ.",
    );
  }
}

export async function handleTuitionConfiguration(
  req: NextRequest,
  operation:
    | "LIST"
    | "ASSIGNABLE_CLASSES"
    | "GET"
    | "CREATE"
    | "UPDATE"
    | "ARCHIVE",
  id?: string,
) {
  try {
    const write = !["LIST", "ASSIGNABLE_CLASSES", "GET"].includes(operation);
    if (write && !hasSameRequestOrigin(req))
      throw new TuitionConfigurationError(
        "ORIGIN_FORBIDDEN",
        403,
        "Yêu cầu không hợp lệ.",
      );
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user)
      return Response.json(
        { error: "Unauthorized", code: "UNAUTHORIZED" },
        { status: 401, headers: privateHeaders },
      );
    const tenant = await requireTenant();
    if (
      write &&
      (req.headers.get(STUDIO_SCOPE_HEADERS.organization) !==
        tenant.organizationId ||
        req.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== session.user.id)
    )
      throw new TuitionConfigurationError(
        "STUDIO_CONTEXT_CHANGED",
        409,
        "Studio hoặc phiên đăng nhập đã thay đổi. Vui lòng tải lại để đối chiếu.",
      );
    if (id !== undefined && (id.length < 1 || id.length > 200))
      throw new TuitionConfigurationError(
        "TUITION_INPUT_INVALID",
        400,
        "Mã cấu hình không hợp lệ.",
      );
    const service = new TuitionConfigurationService(prisma, async (tx) => {
      const permissions = await getUserPermissions(
        session.user.id,
        tenant.organizationId,
        tx,
      );
      const candidates = write
        ? ["class.write", "finance.write"]
        : ["class.read", "finance.read"];
      const selected = candidates.find((candidate) =>
        permissions.some(
          (grant) =>
            grant === "*" ||
            grant === "org.admin" ||
            matchesScopedPermission(grant, candidate),
        ),
      );
      if (!selected) throw new ForbiddenError(candidates.join(" or "));
      await requirePermission(
        session.user.id,
        tenant.organizationId,
        selected,
        tx,
      );
      await tx.$queryRaw`SELECT id FROM app_activations WHERE "organizationId"=${tenant.organizationId} AND "appId"=${TUITION_APPLICATION_ID} FOR SHARE`;
      const activation = await tx.appActivation.findUnique({
        where: {
          organizationId_appId: {
            organizationId: tenant.organizationId,
            appId: TUITION_APPLICATION_ID,
          },
        },
        select: { appId: true, deactivatedAt: true },
      });
      if (
        !resolveApplicationVisibility(activation ? [activation] : [])[
          TUITION_APPLICATION_ID
        ]
      )
        throw new TuitionConfigurationError(
          "APP_TUITIONS_DISABLED",
          403,
          "Ứng dụng Tuitions đang tắt trong studio này. Bật Tuitions miễn phí tại trang Ứng dụng.",
        );
    });
    const org = tenant.organizationId,
      actor = session.user.id;
    const result =
      operation === "ASSIGNABLE_CLASSES"
        ? await service.assignableClasses(
            org,
            actor,
            Object.fromEntries(req.nextUrl.searchParams),
          )
        : operation === "LIST"
          ? await service.list(org, actor)
          : operation === "GET"
            ? { data: await service.get(org, actor, id!) }
            : operation === "CREATE"
              ? await service.create(org, actor, await readCommand(req))
              : operation === "UPDATE"
                ? await service.update(org, actor, id!, await readCommand(req))
                : await service.archive(
                    org,
                    actor,
                    id!,
                    await readCommand(req),
                  );
    return Response.json(result, {
      status: operation === "CREATE" ? 201 : 200,
      headers: privateHeaders,
    });
  } catch (caught) {
    if (caught instanceof TuitionConfigurationError)
      return Response.json(
        {
          error: caught.message,
          code: caught.code,
          commandRejected: isDefinitiveTuitionConfigurationRejection(
            caught.code,
            caught.status,
          ),
        },
        { status: caught.status, headers: privateHeaders },
      );
    if (caught instanceof ZodError)
      return Response.json(
        {
          error:
            "Kiểm tra lại nội dung, số tiền, lịch thu và phiên bản cấu hình.",
          code: "TUITION_INPUT_INVALID",
          commandRejected: true,
        },
        { status: 400, headers: privateHeaders },
      );
    const response = handleApiError(caught);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
