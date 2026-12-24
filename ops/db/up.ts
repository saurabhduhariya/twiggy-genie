import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { bootstrap } from "./bootstrap.ts";
import { localTarget } from "./targets.ts";

const token = () => randomBytes(32).toString("hex");
const envPath = ".env.db";
if (!existsSync(envPath)) {
  const devAdmin = token();
  const testAdmin = token();
  const env = [
    `DEV_POSTGRES_PASSWORD=${devAdmin}`,
    `TEST_POSTGRES_PASSWORD=${testAdmin}`,
    `BOOTSTRAP_DATABASE_URL=postgresql://twiggy_bootstrap:${devAdmin}@127.0.0.1:55432/twiggy_dev`,
    `MIGRATION_DATABASE_URL=postgresql://twiggy_migrator:${token()}@127.0.0.1:55432/twiggy_dev`,
    `DATABASE_URL=postgresql://twiggy_runtime:${token()}@127.0.0.1:55432/twiggy_dev`,
    `TEST_BOOTSTRAP_DATABASE_URL=postgresql://twiggy_bootstrap:${testAdmin}@127.0.0.1:55433/twiggy_test`,
    `TEST_MIGRATION_DATABASE_URL=postgresql://twiggy_migrator:${token()}@127.0.0.1:55433/twiggy_test`,
    `TEST_DATABASE_URL=postgresql://twiggy_runtime:${token()}@127.0.0.1:55433/twiggy_test`,
    "TWIGGY_DISPOSABLE_TEST=1",
    `TEST_DISPOSABLE_TOKEN=${token()}`,
  ];
  writeFileSync(envPath, `${env.join("\n")}\n`, { mode: 0o600, flag: "wx" });
}
process.loadEnvFile(envPath);
try {
  const runtime = localTarget(process.env.DATABASE_URL, "twiggy_dev", "runtime");
  if (!existsSync(".env.runtime")) {
    writeFileSync(".env.runtime", `DATABASE_URL=${runtime.href}\n`, { mode: 0o600, flag: "wx" });
  }
  execFileSync("docker", ["compose", "version"], { stdio: "inherit" });
  execFileSync("docker", ["info", "--format", "{{.ServerVersion}}"], { stdio: "inherit" });
  execFileSync("docker", ["compose", "--env-file", envPath, "up", "-d", "--wait"], {
    stdio: "inherit",
  });
  await bootstrap(false);
  await bootstrap(true);
  console.log("Local PostgreSQL databases are ready for migrations");
} catch {
  console.error("Local PostgreSQL startup or bootstrap failed");
  process.exitCode = 1;
}
