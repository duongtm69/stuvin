import { type NextRequest } from "next/server";
import { handleEnrollmentBilling } from "@/lib/enrollment-billing-api";

type Params = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, params: Params) {
  return handleEnrollmentBilling(req, params, "OPTIONS");
}
export async function POST(req: NextRequest, params: Params) {
  return handleEnrollmentBilling(req, params, "ISSUE");
}
