const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const prismaCli = path.join(root, "node_modules", "prisma", "build", "index.js");
const env = process.env;

const names = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"];
const present = names.filter((n) => env[n]);
const missing = names.filter((n) => present.indexOf(n) === -1);
const hasDb = Boolean(env.DB_HOST && env.DB_NAME && env.DB_USER);
const port = env.DB_PORT || "3306";

if (hasDb) {
  env.DATABASE_URL =
    "mysql://" +
    encodeURIComponent(env.DB_USER) + ":" +
    encodeURIComponent(env.DB_PASSWORD || "") + "@" +
    env.DB_HOST + ":" + port + "/" + env.DB_NAME;
  console.log("[start] DATABASE_URL built from DB_* vars -> " + env.DB_HOST + ":" + port + "/" + env.DB_NAME);
} else {
  console.log("[start] DB_* variables missing. Present: " + present.join(", ") + " | Missing: " + missing.join(", "));
  console.log("[start] Falling back to existing DATABASE_URL: " + (env.DATABASE_URL ? "set" : "NOT set"));
}

const staleMigrations = ["20260810211337_init"];

function removeStaleFolders() {
  for (const name of staleMigrations) {
    const dir = path.join(root, "prisma", "migrations", name);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      console.log("[start] removed stale migration folder " + name);
    }
  }
}

async function clearFailedRecords() {
  if (hasDb === false) return;
  let conn = null;
  try {
    const mysql = require("mysql2/promise");
    conn = await mysql.createConnection({
      host: env.DB_HOST,
      port: Number(port),
      user: env.DB_USER,
      password: env.DB_PASSWORD || "",
      database: env.DB_NAME
    });
    const [rows] = await conn.query(
      "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL"
    );
    for (const row of rows) {
      if (staleMigrations.indexOf(row.migration_name) >= 0) {
        await conn.query(
          "DELETE FROM _prisma_migrations WHERE migration_name = ? AND finished_at IS NULL",
          [row.migration_name]
        );
        console.log("[start] cleared failed migration record " + row.migration_name);
      } else {
        console.log("[start] WARNING: other failed migration record found: " + row.migration_name);
      }
    }
  } catch (err) {
    console.log("[start] failed-record cleanup skipped: " + err.message);
  } finally {
    if (conn) await conn.end();
  }
}

async function main() {
  removeStaleFolders();
  await clearFailedRecords();

  const gen = spawnSync(process.execPath, [prismaCli, "generate"], { stdio: "inherit", env });
  if (gen.status !== 0) console.log("[start] prisma generate failed, continuing");

  const migrate = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], { stdio: "inherit", env });
  if (migrate.status === 0) {
    const child = spawn(process.execPath, [path.join(root, "dist", "server.js")], { stdio: "inherit", env });
    for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
    child.on("exit", (code) => process.exit(code === null ? 1 : code));
  } else {
    console.error("[start] prisma migrate deploy failed");
    process.exit(migrate.status || 1);
  }
}

main();
