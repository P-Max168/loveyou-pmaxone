export const STATUSES = [
  "received",
  "paid",
  "drafting",
  "revising",
  "review",
  "done",
  "cancelled",
] as const;

export type Status = (typeof STATUSES)[number];

/** Korean labels are the product's status names. */
export const STATUS_KO: Record<Status, string> = {
  received: "접수",
  paid: "입금확인",
  drafting: "시안작업",
  revising: "수정중",
  review: "심사중",
  done: "완료",
  cancelled: "취소",
};

const NEXT: Record<Status, readonly Status[]> = {
  received: ["paid", "cancelled"],
  paid: ["drafting", "cancelled"],
  drafting: ["revising", "review", "cancelled"],
  revising: ["drafting", "review", "cancelled"],
  review: ["done", "revising", "cancelled"],
  done: [],
  cancelled: [],
};

export function isStatus(value: string): value is Status {
  return (STATUSES as readonly string[]).includes(value);
}

export function canTransition(from: string, to: string): boolean {
  if (!isStatus(from) || !isStatus(to)) return false;
  if (from === to) return false;
  return NEXT[from].includes(to);
}

export function nextStatuses(from: string): Status[] {
  if (!isStatus(from)) return [];
  return [...NEXT[from]];
}
