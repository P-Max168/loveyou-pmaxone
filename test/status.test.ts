import { describe, expect, it } from "vitest";
import { STATUS_KO, canTransition, isStatus, nextStatuses } from "../src/status.ts";

describe("status transitions", () => {
  it("uses the Korean status names", () => {
    expect(Object.values(STATUS_KO)).toEqual(["접수", "입금확인", "시안작업", "수정중", "심사중", "완료", "취소"]);
  });

  it("follows the production path and allows cancel until the end", () => {
    expect(canTransition("received", "paid")).toBe(true);
    expect(canTransition("paid", "drafting")).toBe(true);
    expect(canTransition("drafting", "revising")).toBe(true);
    expect(canTransition("drafting", "review")).toBe(true);
    expect(canTransition("revising", "drafting")).toBe(true);
    expect(canTransition("revising", "review")).toBe(true);
    expect(canTransition("review", "done")).toBe(true);
    expect(canTransition("review", "revising")).toBe(true);
    for (const status of ["received", "paid", "drafting", "revising", "review"] as const) {
      expect(canTransition(status, "cancelled")).toBe(true);
    }
  });

  it("blocks skips and leaves terminal statuses closed", () => {
    expect(canTransition("received", "done")).toBe(false);
    expect(canTransition("received", "review")).toBe(false);
    expect(canTransition("paid", "done")).toBe(false);
    expect(canTransition("drafting", "done")).toBe(false);
    expect(canTransition("review", "paid")).toBe(false);
    expect(canTransition("done", "revising")).toBe(false);
    expect(canTransition("done", "cancelled")).toBe(false);
    expect(canTransition("cancelled", "received")).toBe(false);
    expect(nextStatuses("done")).toEqual([]);
    expect(nextStatuses("cancelled")).toEqual([]);
  });

  it("rejects the same status, unknown names, and empty input", () => {
    expect(canTransition("received", "received")).toBe(false);
    expect(canTransition("nope", "paid")).toBe(false);
    expect(canTransition("received", "shipped")).toBe(false);
    expect(isStatus("done")).toBe(true);
    expect(isStatus("완료")).toBe(false);
  });
});
