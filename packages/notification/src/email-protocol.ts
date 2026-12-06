import { createHash } from "node:crypto";

/** Version 2 adds a stable non-PII correlation tag. Version 1 wire bodies must remain unchanged. */
export interface EmailWireMetadata {
  protocolVersion: number;
  deliveryKey: string | null;
}
export function emailDeliveryKey(id: string) {
  return `email-${createHash("sha256")
    .update(JSON.stringify(["STUVIN_EMAIL_COMMAND_V2", id]))
    .digest("hex")}`;
}
export function emailRecipientHash(email: string) {
  return createHash("sha256")
    .update(
      JSON.stringify(["STUVIN_EMAIL_RECIPIENT_V1", email.trim().toLowerCase()]),
    )
    .digest("hex");
}
