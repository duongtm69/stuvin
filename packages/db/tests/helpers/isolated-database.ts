/** Refuse fixture writes unless all three connections target the same local test clone. */
export function assertIsolatedDatabase() {
  const keys = [
    "DATABASE_URL",
    "APP_DATABASE_URL",
    "PLATFORM_DATABASE_URL",
  ] as const;
  const roles = ["stuvin", "stuvin_app", "stuvin_platform_admin"];
  const urls = keys.map((key) => new URL(process.env[key] ?? ""));
  if (
    process.env.TEST_USE_APP_ROLE !== "true" ||
    !urls.every(
      (url, index) =>
        ["127.0.0.1", "localhost"].includes(url.hostname) &&
        url.port === "5434" &&
        /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
        url.pathname === urls[0]!.pathname &&
        decodeURIComponent(url.username) === roles[index],
    )
  )
    throw new Error(
      "Database fixtures require matching isolated local5434 clone URLs and all three expected roles",
    );
}
