import { TABLES } from "../db/schema/index.js";
import { policyFor } from "../modules/data/policies.js";
import { getTableColumns } from "drizzle-orm";
const out: Record<string, { policy: boolean; cols: string[] }> = {};
for (const [k, t] of Object.entries(TABLES)) out[k] = { policy: !!policyFor(k), cols: Object.values(getTableColumns(t as never)).map((c: any) => c.name) };
console.log(JSON.stringify(out));
process.exit(0);
