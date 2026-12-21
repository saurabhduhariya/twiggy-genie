import { describe, expect, it } from "vitest";
import { testTargets } from "../../ops/db/targets.ts";
import { createPool } from "../../apps/server/src/db/pool.ts";

const authorized = {
  TWIGGY_DISPOSABLE_TEST: "1",
  TEST_DISPOSABLE_TOKEN: "a".repeat(64),
  TEST_BOOTSTRAP_DATABASE_URL: "postgresql://twiggy_bootstrap:fixture@127.0.0.1:55433/twiggy_test",
  TEST_MIGRATION_DATABASE_URL: "postgresql://twiggy_migrator:fixture@127.0.0.1:55433/twiggy_test",
  TEST_DATABASE_URL: "postgresql://twiggy_runtime:fixture@127.0.0.1:55433/twiggy_test",
};

describe("disposable target authorization before database access", () => {
  it("accepts an explicitly marked local target with three distinct roles", () => {
    expect(testTargets(authorized)).toMatchObject({
      tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });
  it("rejects migration or bootstrap credentials for a runtime pool", () => {
    expect(() => createPool(authorized.TEST_MIGRATION_DATABASE_URL)).toThrow(
      "Invalid runtime database role",
    );
    expect(() => createPool(authorized.TEST_BOOTSTRAP_DATABASE_URL)).toThrow(
      "Invalid runtime database role",
    );
  });
  it.each([
    { TWIGGY_DISPOSABLE_TEST: undefined },
    { TEST_DISPOSABLE_TOKEN: undefined },
    { TEST_DISPOSABLE_TOKEN: "invalid" },
    { TEST_BOOTSTRAP_DATABASE_URL: undefined },
    { TEST_DATABASE_URL: "postgresql://twiggy_runtime:fixture@db.example.com:5432/twiggy_test" },
    { TEST_DATABASE_URL: "postgresql://twiggy_runtime:fixture@127.0.0.1:55433/twiggy_dev" },
    {
      TEST_DATABASE_URL:
        "postgresql://twiggy_runtime:fixture@127.0.0.1:55433/twiggy_test?host=remote.example",
    },
    { TEST_DATABASE_URL: "postgresql://twiggy_runtime:fixture@127.0.0.1/twiggy_test" },
    { TEST_DATABASE_URL: "postgresql://twiggy_runtime:fixture@127.0.0.1:55432/twiggy_test" },
    {
      TEST_MIGRATION_DATABASE_URL:
        "postgresql://twiggy_bootstrap:fixture@127.0.0.1:55433/twiggy_test",
    },
    { DATABASE_URL: "postgresql://another:fixture@localhost:55433/twiggy_test" },
    { MIGRATION_DATABASE_URL: "postgresql://another:fixture@127.0.0.1:55433/twiggy_test" },
  ])("rejects unsafe configuration %#", (change) => {
    expect(() => testTargets({ ...authorized, ...change })).toThrow();
  });
});
