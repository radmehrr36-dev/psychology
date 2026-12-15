import type { WebSocket } from "@fastify/websocket";
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { clientConsents, psychologistClients, supportMessages } from "../db/schema/index.js";
import { isAdmin, type Actor } from "./permissions.js";

/**
 * Realtime مستقل — WebSocket با احراز هویت و مجوز مستقل هر اتاق.
 * کاربر نمی‌تواند با تغییر نام اتاق به داده‌ی دیگران دسترسی پیدا کند؛ عضویت هر اتاق
 * پیش از پذیرش در سمت سرور و بر اساس مالکیت/ارتباط فعال بررسی می‌شود.
 */

export type RoomKind = "user" | "counselor" | "support" | "admin";

export interface Room {
  kind: RoomKind;
  id: string;
}

export const roomKey = (r: Room) => `${r.kind}:${r.id}`;

interface Client {
  socket: WebSocket;
  actor: Actor;
  rooms: Set<string>;
  alive: boolean;
}

const clients = new Set<Client>();

/** بررسی مجوز عضویت در اتاق */
export async function authorizeRoom(actor: Actor, room: Room): Promise<boolean> {
  if (!actor.id) return false;
  switch (room.kind) {
    case "user":
      return room.id === actor.id;
    case "admin":
      return isAdmin(actor) || (actor.accountKind === "support_specialist" && actor.accountStatus === "active");
    case "counselor": {
      const rows = await db
        .select({ p: psychologistClients.psychologistUserId, c: psychologistClients.clientUserId })
        .from(psychologistClients)
        .where(eq(psychologistClients.id, room.id))
        .limit(1);
      const rel = rows[0];
      if (!rel) return false;
      if (rel.p !== actor.id && rel.c !== actor.id) return false;
      // بدون رضایت معتبر (granted و لغونشده) اتاق ارتباطی باز نمی‌شود
      const consent = await db.select({ id: clientConsents.id }).from(clientConsents)
        .where(and(eq(clientConsents.relationshipId, room.id), eq(clientConsents.status, "granted"), isNull(clientConsents.revokedAt))).limit(1);
      return consent.length > 0;
    }
    case "support": {
      if (isAdmin(actor) || actor.accountKind === "support_specialist") return true;
      const rows = await db
        .select({ id: supportMessages.id })
        .from(supportMessages)
        .where(and(eq(supportMessages.id, room.id), or(eq(supportMessages.requesterId, actor.id))))
        .limit(1);
      return rows.length > 0;
    }
    default:
      return false;
  }
}

export function registerSocket(socket: WebSocket, actor: Actor): () => void {
  const client: Client = { socket, actor, rooms: new Set(), alive: true };
  clients.add(client);
  void (async () => {
    const personal: Room = { kind: "user", id: actor.id };
    if (await authorizeRoom(actor, personal)) client.rooms.add(roomKey(personal));
    if (isAdmin(actor) || actor.accountKind === "support_specialist") client.rooms.add(roomKey({ kind: "admin", id: "all" }));
    send(socket, { type: "ready", rooms: [...client.rooms] });
  })();

  socket.on("pong", () => { client.alive = true; });
  socket.on("message", (raw: Buffer) => {
    void handleMessage(client, raw);
  });
  const close = () => { clients.delete(client); };
  socket.on("close", close);
  socket.on("error", close);
  return close;
}

async function handleMessage(client: Client, raw: Buffer): Promise<void> {
  let msg: { type?: string; kind?: RoomKind; id?: string };
  try {
    msg = JSON.parse(raw.toString("utf8"));
  } catch {
    return send(client.socket, { type: "error", message: "قالب پیام نامعتبر است." });
  }
  if (msg.type === "ping") return send(client.socket, { type: "pong", at: Date.now() });
  if ((msg.type === "subscribe" || msg.type === "unsubscribe") && msg.kind && msg.id) {
    const room: Room = { kind: msg.kind, id: String(msg.id).slice(0, 64) };
    if (msg.type === "unsubscribe") {
      client.rooms.delete(roomKey(room));
      return send(client.socket, { type: "unsubscribed", room: roomKey(room) });
    }
    if (!(await authorizeRoom(client.actor, room))) {
      return send(client.socket, { type: "denied", room: roomKey(room), message: "مجوز دسترسی به این اتاق را ندارید." });
    }
    client.rooms.add(roomKey(room));
    return send(client.socket, { type: "subscribed", room: roomKey(room) });
  }
}

function send(socket: WebSocket, payload: unknown): void {
  try {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(payload));
  } catch {
    /* اتصال بسته شده است */
  }
}

function sendToRoom(key: string, message: string): void {
  for (const c of clients) {
    if (!c.rooms.has(key)) continue;
    try {
      if (c.socket.readyState === c.socket.OPEN) c.socket.send(message);
    } catch {
      clients.delete(c);
    }
  }
}

/** انتشار رویداد به اعضای مجاز یک اتاق + اتاق شخصی طرفین (برای فیلترهای user_id در کلاینت) */
export function publish(room: Room, event: string, payload: Record<string, unknown> = {}): void {
  const key = roomKey(room);
  const message = JSON.stringify({ type: "event", room: key, event, payload, at: Date.now() });
  sendToRoom(key, message);
  // رویداد برای اتاق شخصی طرفین هم ارسال می‌شود تا مشترکان «اتاق کاربری خود» آن را دریافت کنند
  for (const uidKey of ["user_id", "psychologist_user_id", "client_user_id"]) {
    const uid = payload[uidKey];
    if (typeof uid === "string" && uid) {
      const userKey = roomKey({ kind: "user", id: uid });
      if (userKey !== key) sendToRoom(userKey, message);
    }
  }
}

export function publishToUser(userId: string, event: string, payload: Record<string, unknown> = {}): void {
  publish({ kind: "user", id: userId }, event, { user_id: userId, ...payload });
}

export function connectionCount(): number {
  return clients.size;
}

/** Heartbeat برای پاک‌سازی اتصال‌های مرده */
export function startHeartbeat(): NodeJS.Timeout {
  return setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        try { c.socket.terminate(); } catch { /* noop */ }
        clients.delete(c);
        continue;
      }
      c.alive = false;
      try { c.socket.ping(); } catch { clients.delete(c); }
    }
  }, 30_000);
}
