import { constantTimeEqual } from "./crypto.ts";

export type BotAuthStatus = "ok" | "unset" | "denied";

/** 404 when the key is unset. Wrong or missing bearer is denied. Comparison is constant-time. */
export async function botAuthStatus(
  authorization: string | null | undefined,
  apiKey: string | undefined,
): Promise<BotAuthStatus> {
  const key = apiKey?.trim() ?? "";
  if (!key) return "unset";
  const header = authorization?.trim() ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  const presented = match?.[1] ?? "";
  const ok = await constantTimeEqual(presented, key);
  return ok ? "ok" : "denied";
}
