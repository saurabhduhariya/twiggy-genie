import { expect, it } from "vitest";
import { releaseTarget } from "../../../ops/release/db.ts";

const release = {
  RELEASE_DATABASE_HOST: "database.example.test",
  DATABASE_URL:
    "postgres://twiggy_runtime:inert@database.example.test/twiggy_release?sslmode=verify-full",
};

it("admits only TLS-verified production credentials for the declared release database", () => {
  expect(releaseTarget(release, "runtime").pathname).toBe("/twiggy_release");
  for (const changed of [
    release.DATABASE_URL.replace("database.example.test", "127.0.0.1:55436"),
    release.DATABASE_URL.replace("twiggy_release", "twiggy_test"),
    release.DATABASE_URL.replace("twiggy_runtime", "twiggy_migrator"),
    release.DATABASE_URL.replace("verify-full", "require"),
  ])
    expect(() => releaseTarget({ ...release, DATABASE_URL: changed }, "runtime")).toThrow(
      /release database target/,
    );
});
