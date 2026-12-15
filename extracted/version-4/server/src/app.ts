import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import compress from "@fastify/compress";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import { env } from "./env.js";
import { errorBody, AppError } from "./core/errors.js";
import { anonymous } from "./core/permissions.js";
import { assertCsrf, CSRF_HEADER, resolveActor } from "./core/session.js";
import { registerSocket, startHeartbeat } from "./core/realtime.js";
import { dataRoutes } from "./modules/data/routes.js";
import { authRoutes } from "./modules/auth/routes.js";
import { rpcRoutes, registerAllRpcs } from "./modules/rpc/routes.js";
import { storageRoutes } from "./modules/storage/routes.js";
import { aiGatewayRoutes } from "./modules/ai/gateway.js";
import { adminFunctionRoutes } from "./modules/rpc/admin-functions.js";
import { hmac } from "./core/crypto.js";
import { db } from "./db/index.js";
import { sessions, users } from "./db/schema/index.js";
import { and, eq, gt, isNull } from "drizzle-orm";
import { actorFromUser } from "./core/permissions.js";
import type { Actor } from "./core/permissions.js";

declare module "fastify" {
  interface FastifyRequest {
    actor: Actor;
  }
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: env.isProd
      ? { level: "info", redact: ["req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']"] }
      : { level: "warn", transport: undefined },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cookie, { secret: env.SESSION_SECRET });
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      cb(null, env.origins.includes(origin));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["content-type", "authorization", CSRF_HEADER],
  });
  await app.register(compress, { global: true, threshold: 1024 });
  await app.register(multipart, { limits: { fileSize: env.maxUploadBytes, files: 1 } });
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  app.addHook("onRequest", async (req) => {
    req.actor = await resolveActor(req).catch(() => anonymous);
  });

  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith(env.API_PREFIX)) return;
    assertCsrf(req, req.actor);
  });

  app.setErrorHandler((error, req, reply) => {
    const { status, body } = errorBody(error);
    if (status >= 500 && !env.isProd) req.log.error({ err: error }, "request_failed");
    reply.code(status).send(body);
  });

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send({ ok: false, error: "not_found", message: "این مسیر در سرور وجود ندارد.", path: req.url });
  });

  registerAllRpcs();

  await app.register(async (scope) => {
    scope.get("/health", async () => ({ ok: true, service: "ariasaze-api", time: new Date().toISOString() }));
    await scope.register(authRoutes);
    await scope.register(dataRoutes);
    await scope.register(rpcRoutes);
    await scope.register(storageRoutes);
    await scope.register(aiGatewayRoutes);
    await scope.register(adminFunctionRoutes);
  }, { prefix: env.API_PREFIX });

  /** WebSocket احراز هویت‌شده — کوکی نشست یا توکن یک‌بارمصرف کوئری */
  app.get("/ws", { websocket: true }, (socket, req) => {
    void (async () => {
      let actor = await resolveActor(req).catch(() => anonymous);
      if (!actor.id) {
        const ticket = (req.query as { ticket?: string })?.ticket;
        if (ticket) {
          const rows = await db.select({ s: sessions, u: users }).from(sessions)
            .innerJoin(users, eq(users.id, sessions.userId))
            .where(and(eq(sessions.tokenHash, hmac(ticket, "session")), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
            .limit(1);
          if (rows[0]) actor = await actorFromUser(rows[0].u, rows[0].s.id, rows[0].s.csrfToken);
        }
      }
      if (!actor.id) {
        socket.send(JSON.stringify({ type: "error", message: "اتصال احراز هویت نشد." }));
        socket.close(4401, "unauthenticated");
        return;
      }
      registerSocket(socket, actor);
    })();
  });

  const heartbeat = startHeartbeat();
  app.addHook("onClose", async () => clearInterval(heartbeat));

  return app;
}

export { AppError };
