import worker from "../../src/index.ts";
import { QA, makeCtx, oaBody, sign } from "./harness.ts";

export async function call(env: any, method: string, path: string, o: { body?: any; headers?: Record<string, string>; cookie?: string; auth?: string | null; ip?: string } = {}) {
  const headers = new Headers(o.headers ?? {});
  if (o.cookie) headers.set("cookie", o.cookie);
  if (o.auth !== undefined && o.auth !== null) headers.set("authorization", o.auth);
  headers.set("cf-connecting-ip", o.ip ?? "10.9.9.9");
  if (method === "POST" && !headers.has("origin")) headers.set("origin", QA.BASE);
  const req = new Request(QA.BASE + path, { method, headers, body: o.body });
  const ctx = makeCtx();
  const res = await worker.fetch(req, env, ctx as any);
  return { res, ctx };
}
export const bot = (env: any, method: string, path: string, body?: any, ip?: string) =>
  call(env, method, path, { auth: "Bearer " + QA.BOT_API_KEY, body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body), headers: body instanceof Uint8Array ? { "content-type": "image/png" } : body !== undefined ? { "content-type": "application/json" } : {}, ip });
export async function deliver(env: any, events: unknown[]) {
  const bytes = oaBody(events);
  const { res, ctx } = await call(env, "POST", "/line/oa-events", { body: bytes, headers: { "x-line-signature": await sign(bytes), "content-type": "application/json" } });
  return { res, ctx };
}
export const flush = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
