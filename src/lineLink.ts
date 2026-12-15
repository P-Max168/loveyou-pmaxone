export type LinkHit = {
  code: string;
  applicationId: string;
  userId: string;
};

export type LinkDecision = {
  applicationId: string | null;
  userId: string | null;
  reason: "order_code" | "login_sub" | "existing" | "none";
};

/**
 * A code in the message names one order and wins.
 * Otherwise keep a link we already stored.
 * Otherwise, if this OA user id equals a LINE Login sub, attach their latest order.
 * Login `sub` and the OA userId match only when both channels share a provider.
 */
export function decideLink(input: {
  codes: string[];
  codeHits: LinkHit[];
  loginUserId: string | null;
  latestApplicationId: string | null;
  existing: { applicationId: string | null; userId: string | null } | null;
}): LinkDecision {
  for (const code of input.codes) {
    const hit = input.codeHits.find((item) => item.code === code);
    if (hit) {
      return { applicationId: hit.applicationId, userId: hit.userId, reason: "order_code" };
    }
  }
  if (input.existing?.applicationId) {
    return {
      applicationId: input.existing.applicationId,
      userId: input.existing.userId ?? input.loginUserId,
      reason: "existing",
    };
  }
  if (input.loginUserId) {
    return {
      applicationId: input.latestApplicationId,
      userId: input.loginUserId,
      reason: "login_sub",
    };
  }
  return {
    applicationId: null,
    userId: input.existing?.userId ?? null,
    reason: "none",
  };
}
