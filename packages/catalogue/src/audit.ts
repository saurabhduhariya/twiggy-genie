import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertCsvParity } from "./csv.ts";
import { dishColumns, restaurantColumns, stageRecords, validateRecords } from "./normalize.ts";

export const archivePath = fileURLToPath(
  new URL("../../../dataset/1797832421911-twiggy_genie_v1.zip", import.meta.url),
);
export const archiveDigest = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f";
const memberNames = [
  "README.md",
  "dishes.csv",
  "dishes.json",
  "intents.json",
  "restaurants.csv",
  "restaurants.json",
] as const;
const prefix = "twiggy_genie_v1/";

function readArchive(path: string) {
  const bytes = readFileSync(path);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== archiveDigest) throw new Error(`dataset ZIP digest mismatch: ${digest}`);
  // Use the same verified bytes for listing and reading, and never extract archive paths to disk.
  const directory = mkdtempSync(join(tmpdir(), "twiggy-catalogue-"));
  try {
    const snapshot = join(directory, "dataset.zip");
    writeFileSync(snapshot, bytes);
    const members = execFileSync("unzip", ["-Z1", snapshot], { encoding: "utf8" })
      .trimEnd()
      .split("\n");
    const allowed = memberNames.map((name) => prefix + name);
    if (
      members.length !== allowed.length ||
      new Set(members).size !== allowed.length ||
      !allowed.every((name) => members.includes(name))
    ) {
      throw new Error("dataset ZIP member allowlist mismatch");
    }
    const contents = new Map(
      memberNames.map((name) => [
        name,
        execFileSync("unzip", ["-p", snapshot, prefix + name], { maxBuffer: 2 * 1024 * 1024 }),
      ]),
    );
    return { digest, contents };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function auditDataset(path = archivePath) {
  const { digest, contents } = readArchive(path);
  function member(name: (typeof memberNames)[number]) {
    const bytes = contents.get(name);
    if (!bytes) throw new Error(`missing archive member ${name}`);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  function json(name: (typeof memberNames)[number]): unknown {
    try {
      return JSON.parse(member(name));
    } catch (error) {
      throw new Error(`${name}: invalid JSON`, { cause: error });
    }
  }
  const records = validateRecords({
    restaurants: json("restaurants.json"),
    dishes: json("dishes.json"),
    intents: json("intents.json"),
  });
  assertCsvParity(
    "restaurants.csv",
    member("restaurants.csv"),
    restaurantColumns,
    records.restaurants,
  );
  assertCsvParity("dishes.csv", member("dishes.csv"), dishColumns, records.dishes);
  const catalogue = stageRecords(records);
  return {
    digest,
    counts: {
      restaurants: catalogue.restaurants.length,
      dishes: catalogue.dishes.length,
      intents: catalogue.intents.length,
      spiceZero: catalogue.dishes.filter((row) => row.spice_level === 0).length,
    },
    catalogue,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { digest, counts, catalogue } = auditDataset(process.argv[2]);
  const normalizedSha256 = createHash("sha256").update(JSON.stringify(catalogue)).digest("hex");
  console.log(JSON.stringify({ digest, counts, normalizedSha256 }, null, 2));
}
