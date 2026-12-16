import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../src/botRate.ts";
import { resetImageWakes } from "../../src/botWake.ts";
import { clearLineNotifyTokenCache } from "../../src/lineToken.ts";
import { QA, UA, applyForm, createUser, imageEvent, installNetGuard, makeEnv, net, png, silenceLogs, textEvent, freshIp } from "./harness.ts";

import { bot, call, deliver, flush } from "./helpers.ts";

describe("HP 정상 주문 시나리오 (가상 고객 A)", () => {
  const env = makeEnv();
  let A: Awaited<ReturnType<typeof createUser>>;
  let orderId = "", code = "";
  const photoIds: string[] = [];
  let assetUrl = "";
  const ip = freshIp();
  beforeAll(() => { installNetGuard(); resetRateLimits(); clearLineNotifyTokenCache(); });
  beforeEach(() => { silenceLogs(); });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(() => { resetImageWakes(); vi.useRealTimers(); });

  it("HP-01 가상 고객 A 주문 생성 (/apply → 303, D1 행·R2 사진 2장)", async () => {
    A = await createUser(env, "A", "line", UA); // LINE Login sub == OA userId (same provider)
    const { res, ctx } = await call(env, "POST", "/apply", { cookie: A.cookie, body: applyForm(A, 2) });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/apply?submitted=1");
    await ctx.settle();
    const rows = env.DB.q("SELECT id, public_code, status, price_baht, oa_line_user_id FROM applications WHERE user_id = ?", A.id);
    expect(rows).toHaveLength(1);
    orderId = rows[0].id; code = rows[0].public_code;
    expect(code).toMatch(/^LY-[A-HJ-NP-Z2-9]{8}$/);
    expect(rows[0].status).toBe("received");
    expect(rows[0].price_baht).toBe(100);
    expect(env.DB.q("SELECT * FROM photos WHERE application_id = ?", orderId)).toHaveLength(2);
    expect(env.PHOTOS.store.size).toBe(2);
  });

  it("HP-02 order.created 깨우기 필드와 Bearer 인증", async () => {
    expect(net.wake).toHaveLength(1);
    const w = net.wake[0];
    expect(w.method).toBe("POST");
    expect(w.headers["authorization"]).toBe("Bearer " + QA.WAKE_SECRET);
    expect(w.headers["content-type"]).toBe("application/json");
    const p = JSON.parse(w.body);
    expect(Object.keys(p).sort()).toEqual(["event_id", "line_user_id", "message", "order_id", "ts", "type"]);
    expect(p.event_id).toBe("order.created:" + orderId);
    expect(p.type).toBe("order.created");
    expect(p.order_id).toBe(orderId);
    expect(p.line_user_id).toBeNull();
    expect(p.message).toBe(code + " person 8 100");
    expect(new Date(p.ts).toISOString()).toBe(p.ts);
  });

  it("HP-03 LINE 주문 코드 메시지 전달 (서명 검증 200, line.message 깨우기)", async () => {
    const { res, ctx } = await deliver(env, [textEvent(UA, "주문 " + code + " 상담 시작")]);
    expect(res.status).toBe(200);
    await ctx.settle();
    expect(net.wake).toHaveLength(2);
    const p = JSON.parse(net.wake[1].body);
    expect(p).toMatchObject({ type: "line.message", order_id: orderId, line_user_id: UA, message: "주문 " + code + " 상담 시작" });
  });

  it("HP-04 고객 A ↔ 주문 연결 (applications.oa_line_user_id, line_contacts)", async () => {
    expect(env.DB.q("SELECT oa_line_user_id FROM applications WHERE id = ?", orderId)[0].oa_line_user_id).toBe(UA);
    const c = env.DB.q("SELECT * FROM line_contacts WHERE oa_user_id = ?", UA)[0];
    expect(c.application_id).toBe(orderId);
    expect(c.user_id).toBe(A.id);
    expect(c.can_push).toBe(1);
  });

  it("HP-05~07 가상 사진 3장 → R2 저장·주문 연결, 20초 묶음 깨우기 1회 (가상 타이머)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ctxs = [];
    for (const id of ["900001", "900002", "900003"]) {
      const { res, ctx } = await deliver(env, [imageEvent(UA, id)]);
      expect(res.status).toBe(200);
      ctxs.push(ctx);
      await flush();
    }
    expect(net.lineContent).toHaveLength(3);
    expect(net.lineContent.every((c) => c.headers["authorization"] === "Bearer " + QA.LINE_TOKEN)).toBe(true);
    const before = net.wake.length;
    await vi.advanceTimersByTimeAsync(19_000); await flush();
    expect(net.wake.length).toBe(before); // 아직 깨우지 않음
    await vi.advanceTimersByTimeAsync(1_500); await flush();
    await Promise.all(ctxs.map((c) => c.settle()));
    expect(net.wake.length).toBe(before + 1);
    const p = JSON.parse(net.wake.at(-1)!.body);
    const rows = env.DB.q("SELECT id, r2_key, user_id FROM photos WHERE application_id = ? AND original_name = 'line' ORDER BY created_at", orderId);
    expect(rows).toHaveLength(3);
    for (const r of rows) { expect(env.PHOTOS.store.has(r.r2_key)).toBe(true); expect(r.user_id).toBe(A.id); photoIds.push(r.id); }
    expect(p.type).toBe("line.message");
    expect(p.order_id).toBe(orderId);
    expect(p.message.split(",").sort()).toEqual(photoIds.map((x) => "image:" + x).sort());
    vi.useRealTimers();
  });

  it("HP-08 모의 비서가 주문·상담 내역 조회 (사진 서명 URL 열림)", async () => {
    const o = await bot(env, "GET", "/bot/orders/" + orderId, undefined, ip);
    expect(o.res.status).toBe(200);
    const j: any = await o.res.json();
    expect(j.order.line_user_id).toBe(UA);
    expect(j.order.public_code).toBe(code);
    expect(j.order.photos).toHaveLength(5);
    const u = new URL(j.order.photos[0].url);
    const img = await call(env, "GET", u.pathname + u.search);
    expect(img.res.status).toBe(200);
    const conv = await bot(env, "GET", "/bot/conversations/" + UA, undefined, ip);
    const cj: any = await conv.res.json();
    expect(cj.can_push).toBe(true);
    expect(cj.order.id).toBe(orderId);
    expect(cj.messages.filter((m: any) => m.message_type === "image")).toHaveLength(3);
    const list = await bot(env, "GET", "/bot/orders?status=received", undefined, ip);
    expect(((await list.res.json()) as any).orders.map((x: any) => x.id)).toContain(orderId);
  });

  it("HP-09 가상 입금 확인 received→paid→drafting (메모 기록)", async () => {
    const a = await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "paid", note: "QA 가상 입금 확인" }, ip);
    expect(a.res.status).toBe(200);
    expect(((await a.res.json()) as any).admin_memo).toMatch(/QA 가상 입금 확인/);
    const b = await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "drafting" }, ip);
    expect(b.res.status).toBe(200);
    expect(env.DB.q("SELECT status FROM applications WHERE id = ?", orderId)[0].status).toBe("drafting");
  });

  it("HP-10 1MB 이하 PNG 시안 업로드 → R2 drafts/, 서명 URL 200", async () => {
    const r = await bot(env, "POST", "/bot/orders/" + orderId + "/assets", png(50_000), ip);
    expect(r.res.status).toBe(200);
    const j: any = await r.res.json();
    expect(j.content_type).toBe("image/png");
    assetUrl = j.url;
    expect(j.preview_url).toBe(j.url + "&preview=1");
    expect([...env.PHOTOS.store.keys()].some((k: string) => k.startsWith("drafts/" + orderId + "/"))).toBe(true);
    const u = new URL(assetUrl);
    const g = await call(env, "GET", u.pathname + u.search);
    expect(g.res.status).toBe(200);
    expect(g.res.headers.get("content-type")).toBe("image/png");
  });

  it("HP-11 모의 LINE 발송 요청과 대상 userId 검증", async () => {
    const r = await bot(env, "POST", "/bot/line/send", { line_user_id: UA, messages: [{ type: "text", text: "시안입니다(QA)" }, { type: "image", url: assetUrl }] }, ip);
    expect(r.res.status).toBe(200);
    expect(net.linePush).toHaveLength(1);
    const p = JSON.parse(net.linePush[0].body);
    expect(net.linePush[0].headers["authorization"]).toBe("Bearer " + QA.LINE_TOKEN);
    expect(p.to).toBe(UA);
    expect(p.messages[1]).toEqual({ type: "image", originalContentUrl: assetUrl, previewImageUrl: assetUrl });
    expect(env.DB.q("SELECT COUNT(*) n FROM line_messages WHERE oa_user_id = ? AND direction = 'out'", UA)[0].n).toBe(2);
  });

  it("HP-12 고객 수정 요청 재현 → 깨우기 + drafting→revising", async () => {
    const w0 = net.wake.length;
    const { ctx } = await deliver(env, [textEvent(UA, "눈을 조금 더 크게 수정해 주세요")]);
    await ctx.settle();
    expect(net.wake.length).toBe(w0 + 1);
    expect(JSON.parse(net.wake.at(-1)!.body)).toMatchObject({ order_id: orderId, message: "눈을 조금 더 크게 수정해 주세요" });
    const r = await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "revising", note: "수정 1회" }, ip);
    expect(r.res.status).toBe(200);
  });

  it("HP-13 재시안 전달과 고객 승인 → review", async () => {
    expect((await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "drafting" }, ip)).res.status).toBe(200);
    const up = await bot(env, "POST", "/bot/orders/" + orderId + "/assets", png(2000, 9), ip);
    const url2 = ((await up.res.json()) as any).url;
    const s = await bot(env, "POST", "/bot/line/send", { line_user_id: UA, messages: [{ type: "image", url: url2 }] }, ip);
    expect(s.res.status).toBe(200);
    expect(JSON.parse(net.linePush.at(-1)!.body).to).toBe(UA);
    const { ctx } = await deliver(env, [textEvent(UA, "좋아요 승인합니다")]);
    await ctx.settle();
    expect(JSON.parse(net.wake.at(-1)!.body).message).toBe("좋아요 승인합니다");
    expect((await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "review" }, ip)).res.status).toBe(200);
  });

  it("HP-14 전이 규칙대로 완료 review→done, 이후 전이 불가", async () => {
    const r = await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "done" }, ip);
    expect(r.res.status).toBe(200);
    const again = await bot(env, "POST", "/bot/orders/" + orderId + "/status", { status: "done" }, ip);
    expect(again.res.status).toBe(409);
    expect(((await again.res.json()) as any).allowed).toEqual([]);
  });

  it("HP-99 실제 외부 호출 0회 (모든 호출이 모의 대상)", () => {
    expect(net.realAttempts).toBe(0);
    expect(net.blocked).toEqual([]);
  });
});
