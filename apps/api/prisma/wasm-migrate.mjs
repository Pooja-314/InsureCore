// Applies/creates Prisma migrations with Prisma's official WASM schema engine (no native binary download).
// Equivalent to `prisma migrate deploy` / `prisma migrate diff`; uses the same _prisma_migrations table.
import { SchemaEngine } from "@prisma/schema-engine-wasm";
import { PrismaPg } from "@prisma/adapter-pg";
import { bindMigrationAwareSqlAdapterFactory } from "@prisma/driver-adapter-utils";
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("prisma/migrations");
const schemaPath = path.resolve("prisma/schema.prisma");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const schema = fs.readFileSync(schemaPath, "utf8");
const adapter = bindMigrationAwareSqlAdapterFactory(new PrismaPg({ connectionString: url }));
const engine = await SchemaEngine.new({ datamodels: [[schemaPath, schema]] }, () => {}, adapter);
const filters = { externalTables: [], externalEnums: [] };

function list() {
  const dirs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()).sort() : [];
  const lock = path.join(dir, "migration_lock.toml");
  return {
    baseDir: dir,
    lockfile: { path: lock, content: fs.existsSync(lock) ? fs.readFileSync(lock, "utf8") : null },
    shadowDbInitScript: "",
    migrationDirectories: dirs.map((d) => ({
      path: path.join(dir, d),
      migrationFile: { path: "migration.sql", content: { tag: "ok", value: fs.readFileSync(path.join(dir, d, "migration.sql"), "utf8") } },
    })),
  };
}

const [cmd, name] = process.argv.slice(2);
if (cmd === "deploy") {
  const r = await engine.applyMigrations({ migrationsList: list(), filters });
  console.log(`applied: ${r.appliedMigrationNames.join(", ") || "none (up to date)"}`);
} else if (cmd === "create" && name) {
  // Only the first (baseline) migration is generated here; later ones use `prisma migrate dev` (native CLI, shadow DB).
  if (list().migrationDirectories.length) { console.error("Migrations exist: use `npx prisma migrate dev --name <name>` for new migrations."); process.exit(2); }
  const r = await engine.diff({ from: { tag: "empty" }, to: { tag: "schemaDatamodel", files: [{ path: schemaPath, content: schema }] }, script: true, shadowDatabaseUrl: null, exitCode: null, filters });
  if (!r.stdout.trim() || r.stdout.includes("empty migration")) { console.log("no changes: schema.prisma matches migrations"); process.exit(0); }
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  fs.mkdirSync(path.join(dir, `${stamp}_${name}`), { recursive: true });
  fs.writeFileSync(path.join(dir, `${stamp}_${name}`, "migration.sql"), r.stdout);
  if (!fs.existsSync(path.join(dir, "migration_lock.toml"))) fs.writeFileSync(path.join(dir, "migration_lock.toml"), 'provider = "postgresql"\n');
  console.log(`created ${stamp}_${name}`);
} else {
  console.error("usage: node prisma/wasm-migrate.mjs deploy | create <name>");
  process.exit(2);
}
await engine.free?.();
process.exit(0);
