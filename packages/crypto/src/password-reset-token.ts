import { createHash } from "node:crypto";

/** Bind the stored reset credential to its user, normalized email and purpose. */
export function passwordResetTokenDigest(
  userId: string,
  email: string,
  token: string,
): string {
  return `rst_sha256_v1_${createHash("sha256")
    .update(
      JSON.stringify([
        "STUVIN_PASSWORD_RESET_V1",
        userId,
        email.trim().toLowerCase(),
        token,
      ]),
    )
    .digest("hex")}`;
}
