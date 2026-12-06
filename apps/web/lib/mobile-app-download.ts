/** Published store destinations for the STUVIN customer app. */
export function getMobileAppDownloads(input: {
  ios?: string | undefined;
  android?: string | undefined;
}): { ios: string | null; android: string | null } {
  function storeUrl(raw: string | undefined, platform: "ios" | "android") {
    if (!raw?.trim()) return null;
    try {
      const url = new URL(raw.trim());
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        url.hash
      )
        return null;

      if (platform === "ios") {
        if (
          url.hostname !== "apps.apple.com" ||
          !/^\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id[1-9]\d*\/?$/.test(
            url.pathname,
          )
        )
          return null;
      } else {
        const packageIds = url.searchParams.getAll("id");
        if (
          url.hostname !== "play.google.com" ||
          url.pathname !== "/store/apps/details" ||
          packageIds.length !== 1 ||
          !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(
            packageIds[0] ?? "",
          )
        )
          return null;
      }
      return url.href;
    } catch {
      return null;
    }
  }

  return {
    ios: storeUrl(input.ios, "ios"),
    android: storeUrl(input.android, "android"),
  };
}
