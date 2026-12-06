/** Extract only challenge identifiers issued in this dispatch's response cookies. */
export function issuedCredentialChallenges(
  headers: readonly string[],
  cookies: { twoFactor: string; trustDevice: string },
): string[] {
  const identifiers = new Set<string>();
  for (const [name, prefix, trusted] of [
    [cookies.twoFactor, "2fa-", false],
    [cookies.trustDevice, "trust-device-", true],
  ] as const) {
    for (const header of headers) {
      if (!header.startsWith(`${name}=`)) continue;
      try {
        const signed = decodeURIComponent(
          header.slice(name.length + 1).split(";")[0] ?? "",
        );
        const signatureAt = signed.lastIndexOf(".");
        if (signatureAt <= 0 || signatureAt === signed.length - 1) continue;
        const value = signed.slice(0, signatureAt);
        const identifier = trusted ? value.split("!")[1] : value;
        // Better Auth's random alphabet includes both hyphen and underscore.
        if (
          identifier?.startsWith(prefix) &&
          /^[A-Za-z0-9_-]+$/.test(identifier.slice(prefix.length))
        )
          identifiers.add(identifier);
      } catch {
        /* A malformed outgoing cookie is never accepted as authority. */
      }
    }
  }
  return [...identifiers];
}
