import { afterEach, describe, expect, it, vi } from "vitest";
import { type ComponentProps } from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { CustomerAppDownloadBanner } from "../components/customer/customer-app-download-banner";
import { getMobileAppDownloads } from "../lib/mobile-app-download";
import messages from "../dictionaries/vi.json";

// Store-shaped fixtures test configuration only; they are never runtime defaults.
const ios = "https://apps.apple.com/vn/app/test-release/id123456789";
const android =
  "https://play.google.com/store/apps/details?id=com.example.release&hl=vi";

afterEach(() => vi.unstubAllEnvs());

function render(iosUrl = "", androidUrl = "") {
  vi.stubEnv("NEXT_PUBLIC_IOS_APP_STORE_URL", iosUrl);
  vi.stubEnv("NEXT_PUBLIC_ANDROID_PLAY_STORE_URL", androidUrl);
  return renderToStaticMarkup(
    jsx(NextIntlClientProvider, {
      locale: "vi",
      timeZone: "Asia/Ho_Chi_Minh",
      messages,
      children: jsx(CustomerAppDownloadBanner, {}),
    } satisfies ComponentProps<typeof NextIntlClientProvider>),
  );
}

describe("STUVIN published app download destinations", () => {
  it("accepts absent environment values without publishing a destination", () => {
    expect(getMobileAppDownloads({ ios: undefined, android: undefined })).toEqual({
      ios: null,
      android: null,
    });
    expect(getMobileAppDownloads({})).toEqual({ ios: null, android: null });
  });

  it("retains configured store listing URLs and locale parameters", () => {
    expect(getMobileAppDownloads({ ios: ` ${ios} `, android })).toEqual({
      ios,
      android,
    });
  });

  it.each([
    ["ios", "#app-store"],
    ["android", "#google-play"],
    ["ios", "http://apps.apple.com/app/id123456789"],
    ["android", "javascript:alert(1)"],
    ["ios", "https://apps.apple.com.evil.invalid/app/id123456789"],
    [
      "android",
      "https://play.google.com@evil.invalid/store/apps/details?id=com.example.release",
    ],
    ["ios", "https://user:password@apps.apple.com/app/id123456789"],
    [
      "android",
      "https://play.google.com:444/store/apps/details?id=com.example.release",
    ],
    ["ios", "https://apps.apple.com"],
    ["ios", "https://apps.apple.com/app/id0"],
    ["android", "https://play.google.com/store/apps"],
    ["android", "https://play.google.com/store/apps/details?id="],
    [
      "android",
      "https://play.google.com/store/apps/details?id=com.example.release&id=com.other.app",
    ],
    ["android", "https://play.google.com/store/apps/details?id=not-a-package"],
    ["ios", "https://apps.apple.com/app/id123456789#download"],
    [
      "ios",
      "https://play.google.com/store/apps/details?id=com.example.release",
    ],
    ["android", "https://apps.apple.com/app/id123456789"],
  ] as const)(
    "does not publish invalid %s destination %s",
    (platform, value) => {
      expect(getMobileAppDownloads({ [platform]: value })).toEqual({
        ios: null,
        android: null,
      });
    },
  );

  it("hides the invitation without an actual configured listing", () => {
    expect(render()).toBe("");
    expect(render("#app-store", "#google-play")).toBe("");
  });

  it("renders only the configured iOS listing and no remote QR", () => {
    const html = render(ios);
    expect(html).toContain(`href="${ios}"`);
    expect(html).toContain('aria-label="Tải trên App Store"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('aria-label="Ẩn lời mời tải ứng dụng"');
    expect(html).not.toContain("Google Play");
    expect(html).not.toContain("qrserver");
    expect(html).not.toContain("stuvin.com/download");
  });

  it("keeps Android available when the iOS configuration is invalid", () => {
    const html = render("#app-store", android);
    expect(html).toContain('aria-label="Tải trên Google Play"');
    expect(html).toContain(android.replaceAll("&", "&amp;"));
    expect(html).not.toContain("App Store");
  });

  it("renders both configured listings without fallback destinations", () => {
    const html = render(ios, android);
    expect(html.match(/<a /g) ?? []).toHaveLength(2);
    expect(html).not.toContain('href="#');
    expect(html).toContain("STUVIN");
  });
});
