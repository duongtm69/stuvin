/** Fail before fixture writes if a test targets the source database or wrong role. */
export function requireIsolatedClassDatabase() {
  let database: string | undefined;
  for (const [key, role] of [
    ["DATABASE_URL", "stuvin"],
    ["APP_DATABASE_URL", "stuvin_app"],
    ["PLATFORM_DATABASE_URL", "stuvin_platform_admin"],
  ] as const) {
    const url = new URL(process.env[key] ?? "");
    if (
      !["127.0.0.1", "localhost"].includes(url.hostname) ||
      url.port !== "5434" ||
      decodeURIComponent(url.username) !== role ||
      !/^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) ||
      (database !== undefined && database !== url.pathname)
    ) {
      throw new Error(
        "Class fixtures require matching isolated local PostgreSQL databases and roles",
      );
    }
    database = url.pathname;
  }
  if (process.env.TEST_USE_APP_ROLE !== "true")
    throw new Error(
      "Class runtime tests require the application database role",
    );
}
