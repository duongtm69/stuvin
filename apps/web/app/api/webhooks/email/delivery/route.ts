import { createEmailReceiptRoute } from "@/lib/email-receipt-route";

export const runtime = "nodejs";
export const POST = createEmailReceiptRoute();
