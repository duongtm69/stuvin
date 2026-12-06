/** Version 1 accepts at most 64 KiB of UTF-8 JSON on the wire. */
export const TUITION_CONFIGURATION_MAX_BODY_BYTES = 64 * 1024;

const definitiveRejections: ReadonlyMap<string, number> = new Map([
  ["TUITION_INPUT_INVALID", 400],
  ["TUITION_CONFIGURATION_INVALID", 400],
  ["TUITION_CURRENCY_PRECISION", 400],
  ["TUITION_BODY_TOO_LARGE", 413],
  ["TUITION_CONFIGURATION_CHANGED", 409],
  ["TUITION_COMMAND_CONFLICT", 409],
  ["TUITION_CLASSES_STILL_ASSIGNED", 409],
  ["TUITION_CLASS_UNAVAILABLE", 409],
  ["TUITION_CLASS_KIND_UNSUPPORTED", 409],
  ["TUITION_CLASS_ALREADY_ASSIGNED", 409],
]);

/** Concurrency, revoked access and unknown failures cannot establish an earlier attempt's outcome. */
export function isDefinitiveTuitionConfigurationRejection(
  code: string | undefined,
  status: number,
): boolean {
  return code !== undefined && definitiveRejections.get(code) === status;
}
