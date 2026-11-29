import { describe, expect, it } from "vitest";
import { isAdminUser, parseAllowlist } from "../src/allowlist.ts";

describe("admin allowlist", () => {
  it("parses comma lists and drops blanks", () => {
    expect(parseAllowlist(" a@b.com, ,c@d.com ")).toEqual(["a@b.com", "c@d.com"]);
    expect(parseAllowlist("")).toEqual([]);
    expect(parseAllowlist(undefined)).toEqual([]);
    expect(parseAllowlist("   ")).toEqual([]);
  });

  it("matches admin emails without caring about case or surrounding spaces", () => {
    const allow = { emails: " Admin@Example.com , other@lab.test ", lineUserIds: "" };
    expect(
      isAdminUser({ email: "admin@example.com", provider: "google", providerUserId: "g-1" }, allow),
    ).toBe(true);
    expect(
      isAdminUser({ email: "  ADMIN@example.com ", provider: "line", providerUserId: "U-other" }, allow),
    ).toBe(true);
    expect(
      isAdminUser({ email: "stranger@example.com", provider: "google", providerUserId: "g-2" }, allow),
    ).toBe(false);
  });

  it("matches LINE user ids only for LINE accounts", () => {
    const allow = { emails: "", lineUserIds: " Uabc123 , Uxyz " };
    expect(isAdminUser({ email: null, provider: "line", providerUserId: "Uabc123" }, allow)).toBe(true);
    expect(isAdminUser({ email: "nope@example.com", provider: "line", providerUserId: "Uxyz" }, allow)).toBe(
      true,
    );
    expect(isAdminUser({ email: null, provider: "google", providerUserId: "Uabc123" }, allow)).toBe(false);
    expect(isAdminUser({ email: null, provider: "line", providerUserId: "Uabc123 " }, allow)).toBe(true);
  });

  it("admits nobody when both lists are empty", () => {
    expect(
      isAdminUser({ email: "admin@example.com", provider: "line", providerUserId: "U1" }, { emails: "", lineUserIds: "" }),
    ).toBe(false);
    expect(
      isAdminUser({ email: null, provider: "line", providerUserId: "U1" }, {}),
    ).toBe(false);
  });
});
