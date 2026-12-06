import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalConfigurationCommand } from "@stuvin/finance/tuition-configuration-contract";
import {
  configurationCommandHash,
  pendingTuitionConfigurationSchema,
  verifyConfigurationAcknowledgement,
} from "../lib/tuition-configuration-client";

describe("Durable tuition configuration command contract", () => {
  const pending = pendingTuitionConfigurationSchema.parse({
    schemaVersion: 1,
    organizationId: "org",
    viewerUserId: "viewer",
    command: {
      operation: "UPDATE",
      id: "ledger",
      input: {
        commandKey: "command_key_123456",
        expectedVersion: 8,
        changes: {
          registrationFeePerChild: "900719925474099.12",
          name: "STUVIN Semester",
        },
      },
    },
  });
  const hash = createHash("sha256")
    .update(canonicalConfigurationCommand(pending.command))
    .digest("hex");
  const valid = {
    success: true,
    id: "ledger",
    revisionId: "revision",
    operation: "UPDATE",
    commandKey: "command_key_123456",
    configurationVersion: 9,
    payloadHash: hash,
    replayed: false,
  };
  it("hashes the exact canonical command identically in the browser and server", async () => {
    expect(await configurationCommandHash(pending.command)).toBe(hash);
    expect(canonicalConfigurationCommand(pending.command)).toContain(
      "900719925474099.12",
    );
  });
  it("requires exact target, version, operation, command key and payload before clearing pending intent", () => {
    expect(
      verifyConfigurationAcknowledgement(valid, pending, hash).revisionId,
    ).toBe("revision");
    for (const patch of [
      { id: "other" },
      { configurationVersion: 10 },
      { operation: "CREATE" },
      { commandKey: "other_command_123456" },
      { payloadHash: "f".repeat(64) },
      { success: false },
    ])
      expect(() =>
        verifyConfigurationAcknowledgement(
          { ...valid, ...patch },
          pending,
          hash,
        ),
      ).toThrow();
    expect(() =>
      verifyConfigurationAcknowledgement({}, pending, hash),
    ).toThrow();
  });
  it("rejects malformed saved commands and unsupported storage versions", () => {
    expect(
      pendingTuitionConfigurationSchema.safeParse({
        ...pending,
        schemaVersion: 2,
      }).success,
    ).toBe(false);
    expect(
      pendingTuitionConfigurationSchema.safeParse({
        ...pending,
        command: {
          ...pending.command,
          input: {
            commandKey: "command_key_123456",
            expectedVersion: 8,
            changes: { registrationFeePerChild: Number("900719925474099.12") },
          },
        },
      }).success,
    ).toBe(false);
    expect(
      pendingTuitionConfigurationSchema.safeParse({
        ...pending,
        command: { ...pending.command, operation: "ARCHIVE" },
      }).success,
    ).toBe(false);
  });
});
