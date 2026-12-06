import { type NextRequest } from "next/server";
import { headers } from "next/headers";
import { auth } from "@stuvin/auth";
import { AppointmentCatalogError } from "@stuvin/location/appointment-catalog-contract";
import { bookingsSelection, customerBookings } from "@/lib/customer-bookings";
import {
  catalogResponse,
  CustomerCatalogError,
} from "@/lib/customer-class-catalog";

export const dynamic = "force-dynamic";
export async function GET(request: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user)
      return catalogResponse({ error: "Unauthorized", bookings: [] }, 401);
    return catalogResponse(
      await customerBookings(session.user.id, bookingsSelection(request)),
    );
  } catch (error) {
    if (error instanceof CustomerCatalogError || error instanceof AppointmentCatalogError)
      return catalogResponse(
        { error: error.message, code: error.code, bookings: [] },
        error instanceof CustomerCatalogError ? error.status : error.statusCode,
      );
    const code =
      error && typeof error === "object" && "code" in error
        ? String(error.code)
        : "UNEXPECTED_ERROR";
    console.error("[Customer Bookings] Operation failed", { code });
    return catalogResponse(
      { error: "Không thể tải lịch đặt. Vui lòng thử lại.", bookings: [] },
      500,
    );
  }
}
