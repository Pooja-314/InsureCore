import { execSync } from "node:child_process";
import pg from "pg";

export default async function setup() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await c.end();
  const opts = { env: process.env, stdio: "pipe" as const };
  execSync("node prisma/wasm-migrate.mjs deploy", opts);
  execSync("npx tsx prisma/seed.ts", opts);
}
