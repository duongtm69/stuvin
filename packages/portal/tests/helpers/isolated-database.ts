/** Refuse fixture writes unless all connections select the same owned local clone and explicit roles. */
export function assertIsolatedDatabase() {
  const urls = [
    "DATABASE_URL",
    "APP_DATABASE_URL",
    "PLATFORM_DATABASE_URL",
  ].map((key) => new URL(process.env[key] ?? ""));
  const roles = ["stuvin", "stuvin_app", "stuvin_platform_admin"];
  if (
    process.env.TEST_USE_APP_ROLE !== "true" ||
    !urls.every(
      (url, index) =>
        decodeURIComponent(url.username) === roles[index] &&
        url.port === "5434" &&
        ["localhost", "127.0.0.1"].includes(url.hostname) &&
        /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
        url.pathname === urls[0]!.pathname,
    )
  ) {
    throw new Error(
      "Database fixtures require matching isolated local5434 clone URLs and all three expected roles",
    );
  }
}
