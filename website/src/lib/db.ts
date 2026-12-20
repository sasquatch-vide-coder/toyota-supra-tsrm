import "server-only";
import { Pool } from "pg";

// Route bundles and development reloads share one bounded pool per Node process.
const shared = globalThis as typeof globalThis & { tsrmPool?: Pool };

function connect(connectionString: string) {
  const pool = new Pool({
    connectionString,
    application_name: "tsrm-web",
    max: 8,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
  });
  pool.on("error", () => console.error("Idle PostgreSQL connection failed"));
  return pool;
}

export const db = process.env.DATABASE_URL
  ? (shared.tsrmPool ??= connect(process.env.DATABASE_URL))
  : null;
