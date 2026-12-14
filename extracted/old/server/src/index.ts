import { buildApp } from "./app.js";
import { env } from "./env.js";
import { pingDatabase, pool } from "./db/index.js";
import { pruneRateEvents } from "./core/permissions.js";
import { processQueue } from "./modules/ai/queue.js";

async function main() {
  const app = await buildApp();
  const dbOk = await pingDatabase();
  if (!dbOk) {
    console.error("✗ اتصال به MySQL برقرار نشد. DATABASE_URL و اجرای docker compose را بررسی کنید.");
    if (env.isProd) process.exit(1);
  } else {
    console.info("✓ اتصال به MySQL برقرار است.");
  }

  await app.listen({ host: env.HOST, port: env.PORT });
  console.info(`✓ آریاسازه API روی http://${env.HOST}:${env.PORT}${env.API_PREFIX} آماده است.`);

  // پاک‌سازی دوره‌ای و پردازش صف AI (بدون نیاز به Redis؛ با Redis هم قابل جایگزینی است)
  const maintenance = setInterval(() => { void pruneRateEvents().catch(() => undefined); }, 3600_000);
  const queueTimer = setInterval(() => { void processQueue(5).catch(() => undefined); }, env.AI_QUEUE_WORKER_INTERVAL_MS);

  const shutdown = async (signal: string) => {
    console.info(`\nدر حال خاموش‌کردن سرور (${signal})…`);
    clearInterval(maintenance);
    clearInterval(queueTimer);
    await app.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
