import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { studioScopeHeaders } from "../lib/studio-scope-contract";
import {
  configurationCommandHash,
  pendingTuitionConfigurationSchema,
  readPendingTuitionConfiguration,
  sendTuitionConfiguration,
  tuitionConfigurationStorageKey,
} from "../lib/tuition-configuration-client";

/** Unit transport faults only. No financial service, PostgreSQL row, or authorization is mocked. */
describe("Tuition configuration pending intent at the transport boundary", () => {
  const values = new Map<string, string>();
  const transport = vi.fn<typeof fetch>();
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
  const command = () =>
    pendingTuitionConfigurationSchema.parse({
      schemaVersion: 1,
      organizationId: "unit_studio",
      viewerUserId: "unit_viewer",
      command: {
        operation: "CREATE",
        id: null,
        input: {
          commandKey: "transport_command_123456",
          assignedClassScheduleIds: [],
          configuration: {
            name: "STUVIN Transport Boundary",
            description: null,
            currency: "USD",
            onlyAllowBookingsViaTuitionLedger: false,
            totalTuitionPriceCap: null,
            registrationFeePerChild: "0",
            maxRegistrationFeePerParent: "0",
            registrationFeeTiming: "AT_CHECKOUT",
            noRegistrationFeeIntervalDays: 0,
            installments: [],
            discounts: [],
          },
        },
      },
    });
  const oversizedCommand = () => {
    const candidate = command();
    if (candidate.command.operation !== "CREATE")
      throw new Error("Expected create fixture");
    candidate.command.input.configuration.description = "漢".repeat(10000);
    candidate.command.input.assignedClassScheduleIds = Array.from(
      { length: 200 },
      (_, index) => String(index).padStart(4, "0") + "x".repeat(196),
    );
    return pendingTuitionConfigurationSchema.parse(candidate);
  };
  beforeEach(() => {
    values.clear();
    transport.mockReset();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_key: string, run: () => Promise<unknown>) => run(),
      },
    });
    vi.stubGlobal("fetch", transport);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("rejects a schema-valid oversized JSON body before persisting or sending an impossible request", async () => {
    const valid = oversizedCommand();
    expect(JSON.stringify(valid.command.input).length).toBeLessThan(64 * 1024);
    expect(
      new TextEncoder().encode(JSON.stringify(valid.command.input)).byteLength,
    ).toBeGreaterThan(64 * 1024);
    // Mirrors the existing API's pre-mutation 413 outcome, not a successful business response.
    transport.mockResolvedValue(
      Response.json(
        {
          error: "Cấu hình vượt giới hạn cho phép.",
          code: "TUITION_BODY_TOO_LARGE",
          commandRejected: false,
        },
        { status: 413 },
      ),
    );
    await expect(sendTuitionConfiguration(valid)).rejects.toThrow();
    expect.soft(transport.mock.calls.length).toBe(0);
    expect(storage.length).toBe(0);
  });

  it("reconciles an oversized command already saved by an older client using the API's explicit non-commit evidence", async () => {
    const candidate = oversizedCommand();
    storage.setItem(
      tuitionConfigurationStorageKey("unit_studio", "unit_viewer"),
      JSON.stringify(candidate),
    );
    transport.mockResolvedValue(
      Response.json(
        {
          error: "Cấu hình vượt giới hạn cho phép.",
          code: "TUITION_BODY_TOO_LARGE",
          commandRejected: true,
        },
        { status: 413 },
      ),
    );
    await expect(sendTuitionConfiguration(candidate)).rejects.toThrow();
    expect(transport.mock.calls.length).toBe(1);
    expect(storage.length).toBe(0);
  });

  it("preserves the exact request after an unknown outcome and reconciles its matching acknowledgement", async () => {
    const candidate = command();
    const payloadHash = await configurationCommandHash(candidate.command);
    transport.mockResolvedValueOnce(
      Response.json({ error: "Unknown outcome" }, { status: 503 }),
    );
    await expect(sendTuitionConfiguration(candidate)).rejects.toThrow();
    const saved = readPendingTuitionConfiguration("unit_studio", "unit_viewer");
    expect(saved).toEqual(candidate);
    transport.mockResolvedValueOnce(
      Response.json(
        {
          success: true,
          id: "ledger",
          revisionId: "revision",
          operation: "CREATE",
          commandKey: candidate.command.input.commandKey,
          configurationVersion: 1,
          payloadHash,
          replayed: true,
        },
        { status: 201 },
      ),
    );
    await expect(sendTuitionConfiguration(saved!)).resolves.toMatchObject({
      id: "ledger",
      replayed: true,
    });
    expect(transport.mock.calls[0]?.[1]?.body).toBe(
      transport.mock.calls[1]?.[1]?.body,
    );
    for (const [, request] of transport.mock.calls) expect(request?.headers).toMatchObject(studioScopeHeaders(candidate));
    expect(storage.length).toBe(0);
  });

  it("gives an actionable connection error while preserving the command for exact replay", async () => {
    const candidate = command();
    transport.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(sendTuitionConfiguration(candidate)).rejects.toThrow(
      /đối chiếu/i,
    );
    const saved = readPendingTuitionConfiguration("unit_studio", "unit_viewer");
    expect(saved).toEqual(candidate);
    const payloadHash = await configurationCommandHash(candidate.command);
    transport.mockResolvedValueOnce(
      Response.json(
        {
          success: true,
          id: "ledger",
          revisionId: "revision",
          operation: "CREATE",
          commandKey: candidate.command.input.commandKey,
          configurationVersion: 1,
          payloadHash,
          replayed: true,
        },
        { status: 201 },
      ),
    );
    await expect(sendTuitionConfiguration(saved!)).resolves.toMatchObject({
      id: "ledger",
      replayed: true,
    });
    expect(transport.mock.calls[0]?.[1]?.body).toBe(
      transport.mock.calls[1]?.[1]?.body,
    );
    expect(storage.length).toBe(0);
  });

  it("keeps a pending command when access is revoked before replay can establish its outcome", async () => {
    const candidate = command();
    transport.mockResolvedValue(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    await expect(sendTuitionConfiguration(candidate)).rejects.toThrow(
      "Forbidden",
    );
    expect(
      readPendingTuitionConfiguration("unit_studio", "unit_viewer"),
    ).toEqual(candidate);
  });

  it("keeps the same command for an inconclusive concurrency failure even if a broad error flag says rejected", async () => {
    const candidate = command();
    transport.mockResolvedValue(
      Response.json(
        {
          error: "Đối chiếu lại cùng mã lưu.",
          code: "TUITION_CONCURRENT_CHANGE",
          commandRejected: true,
        },
        { status: 409 },
      ),
    );
    await expect(sendTuitionConfiguration(candidate)).rejects.toThrow();
    expect(
      readPendingTuitionConfiguration("unit_studio", "unit_viewer"),
    ).toEqual(candidate);
  });

  it("permits editing again after an explicit non-commit rejection", async () => {
    transport.mockResolvedValue(
      Response.json(
        {
          error: "Configuration changed",
          code: "TUITION_CONFIGURATION_CHANGED",
          commandRejected: true,
        },
        { status: 409 },
      ),
    );
    await expect(sendTuitionConfiguration(command())).rejects.toThrow(
      "Configuration changed",
    );
    expect(storage.length).toBe(0);
  });
});
