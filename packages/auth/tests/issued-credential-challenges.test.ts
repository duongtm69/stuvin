import { describe, expect, it } from "vitest";
import { issuedCredentialChallenges } from "../src/issued-credential-challenges";

const cookies = {
  twoFactor: "better-auth.two_factor",
  trustDevice: "better-auth.trust_device",
};
const issued = (name: string, value: string) =>
  `${name}=${encodeURIComponent(`${value}.signature`)}; Path=/; HttpOnly`;

describe("issued credential challenge cleanup", () => {
  it.each(["abc123", "abc-def", "abc_def", "A_-z9"])(
    "retains the complete Better Auth alphabet: %s",
    (suffix) => {
      expect(
        issuedCredentialChallenges(
          [issued(cookies.twoFactor, `2fa-${suffix}`)],
          cookies,
        ),
      ).toEqual([`2fa-${suffix}`]);
    },
  );

  it("extracts the identifier from an encoded signed trusted-device cookie", () => {
    expect(
      issuedCredentialChallenges(
        [issued(cookies.trustDevice, "user-hash!trust-device-A_-z9")],
        cookies,
      ),
    ).toEqual(["trust-device-A_-z9"]);
  });

  it("ignores unrelated, expired, malformed and mismatched cookie values", () => {
    expect(
      issuedCredentialChallenges(
        [
          issued("client.two_factor", "2fa-foreign"),
          `${cookies.twoFactor}=; Max-Age=0`,
          `${cookies.twoFactor}=%broken.signature`,
          `${cookies.twoFactor}=2fa-unsigned`,
          `${cookies.twoFactor}=2fa-empty-signature.`,
          issued(cookies.twoFactor, "trust-device-wrong-cookie"),
          issued(cookies.trustDevice, "user!2fa-wrong-cookie"),
          issued(cookies.twoFactor, "2fa-"),
          issued(cookies.twoFactor, "2fa-invalid/id"),
        ],
        cookies,
      ),
    ).toEqual([]);
  });

  it("deduplicates IDs without conflating two-factor and trusted-device records", () => {
    expect(
      issuedCredentialChallenges(
        [
          issued(cookies.twoFactor, "2fa-A_-z9"),
          issued(cookies.twoFactor, "2fa-A_-z9"),
          issued(cookies.trustDevice, "user!trust-device-A_-z9"),
        ],
        cookies,
      ),
    ).toEqual(["2fa-A_-z9", "trust-device-A_-z9"]);
  });
});
