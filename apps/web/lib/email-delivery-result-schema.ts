import { z } from "zod";

/** Browser acknowledgement requires a durable command and a consistent delivery state. */
export const emailDeliveryResultSchema = z
  .object({
    logId: z.string().min(1),
    queued: z.literal(true),
    status: z.enum([
      "PENDING",
      "PROCESSING",
      "SENT",
      "DELIVERED",
      "REJECTED",
      "UNKNOWN",
      "EXPIRED",
      "CANCELLED",
      "BOUNCED",
      "FAILED",
      "COMPLAINED",
    ]),
    success: z.boolean(),
    deliveryConfirmed: z.boolean(),
    message: z.string().min(1),
  })
  .refine(
    (value) =>
      value.deliveryConfirmed === (value.status === "DELIVERED") &&
      value.success ===
        (value.status === "SENT" || value.status === "DELIVERED"),
  );
