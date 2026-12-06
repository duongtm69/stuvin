import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import {
  catalogResponse,
  catalogSelection,
  customerClassCatalog,
  CustomerCatalogError,
} from "@/lib/customer-class-catalog";

export const dynamic = "force-dynamic";
export async function GET(request: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user)
      return catalogResponse({ error: "Unauthorized", classes: [] }, 401);
    return catalogResponse(
      await customerClassCatalog(session.user.id, catalogSelection(request)),
    );
  } catch (error) {
    if (error instanceof CustomerCatalogError)
      return catalogResponse(
        { error: error.message, code: error.code, classes: [] },
        error.status,
      );
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "UNEXPECTED_ERROR";
    console.error("[Customer Classes] Operation failed", { code });
    return catalogResponse(
      { error: "Không thể tải danh sách lớp.", classes: [] },
      500,
    );
  }
}
