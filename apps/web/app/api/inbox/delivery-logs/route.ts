import { createEmailDeliveryRoutes } from "@/lib/email-delivery-api";

const handlers = createEmailDeliveryRoutes();
export const GET = handlers.GET;
export const POST = handlers.POST;
