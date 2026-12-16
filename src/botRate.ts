type Bucket = { resetAt: number; count: number };

const buckets = new Map<string, Bucket>();

export function resetRateLimits(): void {
  buckets.clear();
}

/** Fixed window. Returns false when this key is already at the limit. */
export function allowRequest(key: string, now: number, limit: number, windowMs: number): boolean {
  const slot = buckets.get(key);
  if (!slot || now >= slot.resetAt) {
    buckets.set(key, { resetAt: now + windowMs, count: 1 });
    return true;
  }
  if (slot.count >= limit) return false;
  slot.count += 1;
  return true;
}

export const BOT_RATE = {
  read: { limit: 120, windowMs: 60_000 },
  send: { limit: 30, windowMs: 60_000 },
  asset: { limit: 20, windowMs: 60_000 },
  status: { limit: 30, windowMs: 60_000 },
  anon: { limit: 30, windowMs: 60_000 },
} as const;

export type BotRateKind = keyof typeof BOT_RATE;

export function botRateKind(method: string, path: string): BotRateKind {
  if (method === "POST" && path.endsWith("/assets")) return "asset";
  if (method === "POST" && (path.endsWith("/status") || path.endsWith("/link"))) return "status";
  if (method === "POST" && (path.endsWith("/line/send") || path.endsWith("/notify-test"))) return "send";
  return "read";
}
