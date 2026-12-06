import { type NextRequest } from "next/server";
import { handleEnrollmentBilling } from "@/lib/enrollment-billing-api";

export async function POST(
  req: NextRequest,
  params: { params: Promise<{ id: string }> },
) {
  return handleEnrollmentBilling(req, params, "QUOTE");
}
