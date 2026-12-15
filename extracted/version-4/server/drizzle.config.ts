import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL ?? "mysql://ariasaze:ariasaze_dev_password@127.0.0.1:3306/ariasaze";

export default defineConfig({
  schema: "./drizzle/schema.bundle.cjs",
  out: "./drizzle",
  dialect: "mysql",
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
