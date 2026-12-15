import { pool } from "../db/index.js";
import { processQueue } from "../modules/ai/queue.js";
import { env } from "../env.js";

/** Worker مستقل صف AI — قابل اجرا به‌صورت سرویس جدا روی VPS */
async function main() {
  const once = process.argv.includes("--once");
  console.info("✓ Worker صف هوش مصنوعی آغاز شد.");
  for (;;) {
    const summary = await processQueue(10).catch((e) => {
      console.error("خطای پردازش صف:", e instanceof Error ? e.message : e);
      return null;
    });
    if (summary && summary.processed > 0) console.info(JSON.stringify(summary));
    if (once) break;
    await new Promise((r) => setTimeout(r, env.AI_QUEUE_WORKER_INTERVAL_MS));
  }
  await pool.end();
}

void main();
