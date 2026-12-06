import { describe, expect, it } from "vitest";
import { isDefinitiveTuitionConfigurationRejection } from "../lib/tuition-configuration-transport-contract";

describe("Tuition configuration outcome evidence", () => {
  it("requires a recognized rejection and its matching HTTP status to release the saved command", () => {
    expect(
      isDefinitiveTuitionConfigurationRejection("TUITION_BODY_TOO_LARGE", 413),
    ).toBe(true);
    expect(
      isDefinitiveTuitionConfigurationRejection(
        "TUITION_CONFIGURATION_CHANGED",
        409,
      ),
    ).toBe(true);
    expect(
      isDefinitiveTuitionConfigurationRejection("TUITION_INPUT_INVALID", 400),
    ).toBe(true);
    expect(
      isDefinitiveTuitionConfigurationRejection(
        "TUITION_COMMAND_CONFLICT",
        409,
      ),
    ).toBe(true);
    expect(
      isDefinitiveTuitionConfigurationRejection(
        "TUITION_CLASS_KIND_UNSUPPORTED",
        409,
      ),
    ).toBe(true);
    expect(
      isDefinitiveTuitionConfigurationRejection("TUITION_BODY_TOO_LARGE", 500),
    ).toBe(false);
    expect(
      isDefinitiveTuitionConfigurationRejection(
        "TUITION_CONFIGURATION_CHANGED",
        403,
      ),
    ).toBe(false);
  });

  it("preserves the command for concurrency, revoked access, missing or unknown evidence", () => {
    for (const [code, status] of [
      ["TUITION_CONCURRENT_CHANGE", 409],
      ["TUITION_ACTOR_UNAVAILABLE", 403],
      ["APP_CLASSES_DISABLED", 403],
      ["APP_TUITIONS_DISABLED", 403],
      ["STUDIO_CONTEXT_CHANGED", 409],
      ["TUITION_CONFIGURATION_NOT_FOUND", 404],
      ["UNRECOGNIZED_REJECTION", 400],
      [undefined, 409],
      [undefined, 503],
    ] as const)
      expect(isDefinitiveTuitionConfigurationRejection(code, status)).toBe(
        false,
      );
  });
});
