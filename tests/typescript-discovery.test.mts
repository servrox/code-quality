import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { discoverLintFiles } from "../quality/lint-discovery.mjs";
import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const source = "export const value = 1;\n";

void test("coverage reports native-selected symlink files outside their project", (context) => {
  const { root, coverage, write } = coverageFixture(context, {
    "tsconfig.json": { files: ["src/covered.ts"] },
    "src/covered.ts": source,
    "src/outside.ts": source,
    "shared/source.ts": source,
  });
  symlinkSync("../shared/source.ts", path.join(root, "src/linked.ts"));
  symlinkSync("../shared", path.join(root, "src/linked"), "dir");

  assert.deepEqual(coverage().toSorted(), [
    "Type-aware lint includes src/linked.ts, which is outside tsconfig.json.",
    "Type-aware lint includes src/linked/source.ts, which is outside tsconfig.json.",
    "Type-aware lint includes src/outside.ts, which is outside tsconfig.json.",
  ]);

  write("tsconfig.json", { include: ["src"] });
  assert.deepEqual(coverage(), []);
});

void test("JavaScript symlink discovery does not require a TypeScript project", (context) => {
  const { root, coverage } = coverageFixture(context, {
    "src/index.js": source,
    "shared/index.js": source,
  });
  symlinkSync("../shared/index.js", path.join(root, "src/linked.js"));

  assert.deepEqual(coverage(), []);
});

void test("lint discovery still rejects missing and outside tool-reported paths", (context) => {
  const { root, write } = coverageFixture(context, { "src/index.ts": source });
  const entry = path.join(root, "discovery.mjs");

  for (const file of ["../outside.ts", "src/missing.ts", "src"]) {
    write("discovery.mjs", `process.stdout.write(${JSON.stringify(`${file}\n`)});`);

    assert.throws(
      () => discoverLintFiles(root, entry, {}, ["src"]),
      /Expected a repository-relative path|Missing or invalid discovered lint file/u,
      file
    );
  }
});
