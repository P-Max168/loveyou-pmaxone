import { describe, expect, it } from "vitest";
import { hmacHex, oauthBrowserMatches, readSessionId, sha256Hex, signSessionId, webhookSigningPayload } from "../src/crypto.ts";
import { allPhotosClaimed } from "../src/db.ts";
import { publicBase, safeNext } from "../src/http.ts";

describe("public origin", () => {
  it("keeps local hosts on the request origin and uses the canonical host elsewhere", () => {
    expect(publicBase("https://loveyou.pmaxone.com", "http://127.0.0.1:8787/login")).toBe(
      "http://127.0.0.1:8787",
    );
    expect(publicBase("https://loveyou.pmaxone.com/", "http://localhost:8787/login")).toBe(
      "http://localhost:8787",
    );
    expect(publicBase("https://loveyou.pmaxone.com/", "https://loveyou.workers.dev/login")).toBe(
      "https://loveyou.pmaxone.com",
    );
    expect(publicBase(undefined, "https://loveyou.workers.dev/login")).toBe("https://loveyou.workers.dev");
  });

  it("only allows apply and admin as post-login paths", () => {
    expect(safeNext("/admin")).toBe("/admin");
    expect(safeNext("/apply")).toBe("/apply");
    expect(safeNext("https://evil.example/admin")).toBe("/apply");
    expect(safeNext(null)).toBe("/apply");
  });
});

describe("signed session cookie", () => {
  it("round-trips a session id and rejects tampering", async () => {
    const secret = "test-session-secret";
    const id = "33333333-3333-4333-8333-333333333333";
    const token = await signSessionId(id, secret);
    expect(await readSessionId(token, secret)).toBe(id);
    expect(await readSessionId(token, "other-secret")).toBeNull();
    expect(await readSessionId(`${id}.aaaa`, secret)).toBeNull();
    expect(await readSessionId(`not-a-uuid.${token.split(".")[1]}`, secret)).toBeNull();
  });

  it("signs webhook bodies as timestamp.body", async () => {
    const body = JSON.stringify({ event: "application.created" });
    const payload = webhookSigningPayload("1700000000", body);
    expect(payload).toBe(`1700000000.${body}`);
    const sig = await hmacHex("hook-secret", payload);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(await hmacHex("hook-secret", payload)).toBe(sig);
    expect(await hmacHex("other", payload)).not.toBe(sig);
  });
});

describe("oauth browser binding", () => {
  it("accepts only the browser token that started the login", async () => {
    const token = "browser-token";
    const hash = await sha256Hex(token);
    expect(await oauthBrowserMatches(token, hash)).toBe(true);
    expect(await oauthBrowserMatches("other-browser", hash)).toBe(false);
    expect(await oauthBrowserMatches(null, hash)).toBe(false);
    expect(await oauthBrowserMatches(token, "")).toBe(false);
  });
});

describe("photo claim", () => {
  it("requires every staged photo update to change one row", () => {
    expect(allPhotosClaimed([1, 1], 2)).toBe(true);
    expect(allPhotosClaimed([1, 0], 2)).toBe(false);
    expect(allPhotosClaimed([2], 1)).toBe(false);
    expect(allPhotosClaimed([], 0)).toBe(false);
  });
});
