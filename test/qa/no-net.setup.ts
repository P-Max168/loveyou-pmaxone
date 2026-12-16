// Every test file starts with real fetch replaced by a refusing counter.
// A test that needs a response stubs fetch itself. Anything that reaches here fails the file.
import { afterAll, expect } from "vitest";

let attempts = 0;
const refuse = async (input: unknown) => {
  attempts += 1;
  const url = typeof input === "string" ? input : (input as { url?: string })?.url;
  throw new Error(`no-net: refused ${url ?? "request"}`);
};
(globalThis as { fetch: unknown }).fetch = refuse;

afterAll(() => {
  expect(attempts, "real network attempts in this test file").toBe(0);
});
