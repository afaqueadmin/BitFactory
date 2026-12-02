require("dotenv").config();
const { Client } = require("pg");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// Prisma migrate can't reach Neon from every machine, so this applies the
// migration with pg in one transaction and records it in _prisma_migrations.
//
// Payback location rates v2: payback_location_rates gets profileType
// (CLIENT / COMPANY, existing rows CLIENT) and an optional machineCost;
// monthlyAmount becomes optional (CHECK: one of the two is set); the unique
// index now includes profileType. Existing rows keep their values.
//
// singlesig test branch (ep-green-haze, --target=test) first, prod after
// sign-off (decided 2026-12-02). It refuses any other host, and does a dry run
// (everything, checks included, then rolled back) unless --apply is given.
// The prod URL is the commented DATABASE_URL line in .env (DATABASE_URL in
// the shell wins).
//
//   node scripts/apply-payback-location-rates-v2-migration.js --target=test           dry run (test)
//   node scripts/apply-payback-location-rates-v2-migration.js --target=test --apply   apply (test)
//   drop --target=test for prod (ep-misty-fog)
const MIGRATION_NAME = "20261202130000_payback_location_rates_v2";
const PRODUCTION_HOST = "ep-misty-fog";
const TEST_HOST = "ep-green-haze";
const APPLY = process.argv.includes("--apply");
const TEST = process.argv.includes("--target=test");
const HOST = TEST ? TEST_HOST : PRODUCTION_HOST;

const sqlPath = path.join(
  __dirname,
  "..",
  "prisma",
  "migrations",
  MIGRATION_NAME,
  "migration.sql",
);
const sql = fs.readFileSync(sqlPath, "utf8");
const checksum = crypto.createHash("sha256").update(sql).digest("hex");

const TABLE = "payback_location_rates";
const TABLE_COLUMNS = 10;
const OLD_INDEX = "payback_location_rates_space_model_user_key";
const UNIQUE_INDEX = "payback_location_rates_profile_space_model_user_key";
const CHECK_NAME = "payback_location_rates_has_value_check";
// Existing tables whose row counts must not change.
const COUNTED = ["spaces", "users", "payback_config", TABLE];

function productionUrl() {
  if (process.env.DATABASE_URL?.includes(PRODUCTION_HOST)) {
    return process.env.DATABASE_URL;
  }
  const line = fs
    .readFileSync(path.join(__dirname, "..", ".env"), "utf8")
    .split(/\r?\n/)
    .find((l) => /^#\s*DATABASE_URL=/.test(l) && l.includes(PRODUCTION_HOST));
  if (!line) throw new Error("Prod DATABASE_URL not found");
  return line.replace(/^#\s*DATABASE_URL=/, "").replace(/^"|"$/g, "");
}

async function counts(client) {
  const r = await client.query(
    COUNTED.map(
      (t) => `SELECT '${t}' AS t, count(*)::int AS n FROM "${t}"`,
    ).join(" UNION ALL "),
  );
  return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
}

async function migrate(client) {
  // The database must be level with the code before this one.
  const folders = fs
    .readdirSync(path.join(__dirname, "..", "prisma", "migrations"), {
      withFileTypes: true,
    })
    .filter((d) => d.isDirectory() && d.name !== MIGRATION_NAME)
    .map((d) => d.name);
  const recorded = (
    await client.query(
      `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`,
    )
  ).rows.map((r) => r.migration_name);
  if (recorded.includes(MIGRATION_NAME)) {
    console.log("Migration already recorded, skipping.");
    return;
  }
  const missing = folders.filter((f) => !recorded.includes(f));
  const extra = recorded.filter((r) => !folders.includes(r));
  console.log(
    `Migrations: ${folders.length} folders before this one, ${recorded.length} recorded`,
  );
  if (missing.length) throw new Error(`Not applied yet: ${missing.join(", ")}`);
  if (extra.length)
    console.log(`Recorded but not in this branch: ${extra.join(", ")}`);

  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '10s'");

  const exists = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1
       AND column_name IN ('profileType', 'machineCost')`,
    [TABLE],
  );
  if (exists.rowCount) throw new Error(`Already has v2 columns: ${TABLE}`);

  const before = await counts(client);
  console.log("Row counts before:", JSON.stringify(before));

  console.log("Running migration.sql ...");
  await client.query(sql);

  const columns = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1`,
    [TABLE],
  );
  console.log(`${TABLE}: ${columns.rowCount} columns`);
  if (columns.rowCount !== TABLE_COLUMNS) {
    throw new Error(
      `Unexpected column count (expected ${TABLE_COLUMNS}) - rolling back`,
    );
  }

  const index = await client.query(
    `SELECT indexdef FROM pg_indexes WHERE indexname = $1`,
    [UNIQUE_INDEX],
  );
  console.log("Unique index:", index.rows[0]?.indexdef);
  if (!index.rows[0]?.indexdef.includes("UNIQUE")) {
    throw new Error(
      "profile/space/model/user unique index missing - rolling back",
    );
  }
  const old = await client.query(
    `SELECT 1 FROM pg_indexes WHERE indexname = $1`,
    [OLD_INDEX],
  );
  if (old.rowCount)
    throw new Error("Old unique index still there - rolling back");

  const check = await client.query(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = $1`,
    [CHECK_NAME],
  );
  console.log("Check:", check.rows[0]?.def);
  if (!check.rowCount)
    throw new Error("CHECK constraint missing - rolling back");

  const profiles = await client.query(
    `SELECT "profileType", count(*)::int AS n FROM "${TABLE}" GROUP BY 1`,
  );
  console.log("Rows by profile:", JSON.stringify(profiles.rows));

  const after = await counts(client);
  console.log("Row counts after:", JSON.stringify(after));
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    throw new Error("Existing row counts changed - rolling back");
  }

  await client.query(
    `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
     VALUES ($1, $2, now(), $3, NULL, NULL, now(), 1)`,
    [crypto.randomUUID(), checksum, MIGRATION_NAME],
  );

  if (APPLY) {
    await client.query("COMMIT");
    console.log("Migration applied and recorded:", MIGRATION_NAME);
  } else {
    await client.query("ROLLBACK");
    console.log("Dry run OK - rolled back:", MIGRATION_NAME);
  }
}

(async () => {
  const url = TEST ? process.env.DATABASE_URL : productionUrl();
  if (!url) throw new Error("DATABASE_URL not set");
  const host = new URL(url).hostname;
  console.log("Database host:", host, APPLY ? "(APPLY)" : "(DRY RUN)");
  if (!host.includes(HOST)) {
    throw new Error(`Refusing to run: the database isn't ${HOST}`);
  }

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 60000,
  });
  await client.connect();
  try {
    await migrate(client);
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
