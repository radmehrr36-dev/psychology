import type { Actor } from "../../core/permissions.js";
import type { Executor } from "../../db/index.js";

export interface RpcContext {
  actor: Actor;
  exec: Executor;
  ip?: string;
}

export type RpcHandler = (args: Record<string, unknown>, ctx: RpcContext) => Promise<unknown>;

export const RPC_REGISTRY = new Map<string, RpcHandler>();

export function defineRpc(name: string, handler: RpcHandler): void {
  RPC_REGISTRY.set(name, handler);
}

export function defineRpcGroup(handlers: Record<string, RpcHandler>): void {
  for (const [name, fn] of Object.entries(handlers)) defineRpc(name, fn);
}

/* ─────────── کمک‌کننده‌های ورودی ─────────── */
export const str = (v: unknown, def = ""): string => (typeof v === "string" ? v : v == null ? def : String(v));
export const optStr = (v: unknown): string | null => {
  const s = str(v).trim();
  return s ? s : null;
};
export const num = (v: unknown, def = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
};
export const bool = (v: unknown, def = false): boolean => (typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : def);
export const uuidOf = (v: unknown): string => str(v).trim();
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const dateOnly = (d: Date): string => d.toISOString().slice(0, 10);

/** تاریخ محلی تهران برای «امروز» (مطابق منطق قبلی submission_date) */
export function tehranToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
