/** Core applications use their defaults; optional applications require an activation. */
export function resolveApplicationVisibility(
  records: readonly {
    appId: string;
    deactivatedAt: Date | string | null;
  }[],
): Record<string, boolean> {
  return {
    "app-classes": true,
    "app-appointments": true,
    "app-pos": true,
    "app-self-checkin": true,
    "app-tuitions": false,
    ...Object.fromEntries(
      records.map((record) => [record.appId, record.deactivatedAt === null]),
    ),
  };
}
