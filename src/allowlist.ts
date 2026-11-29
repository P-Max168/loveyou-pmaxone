export function parseAllowlist(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function isAdminUser(
  user: { email: string | null; provider: string; providerUserId: string },
  allow: { emails?: string | null; lineUserIds?: string | null },
): boolean {
  const emails = parseAllowlist(allow.emails).map((email) => email.toLowerCase());
  const lineIds = parseAllowlist(allow.lineUserIds);
  const email = user.email?.trim().toLowerCase() ?? "";
  if (email && emails.includes(email)) return true;
  if (user.provider === "line" && lineIds.includes(user.providerUserId.trim())) return true;
  return false;
}
