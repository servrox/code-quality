import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";

import { z } from "zod";

import pkg from "../package.json" with { type: "json" };
import { loadConfig } from "../quality/config.mjs";
import { fixFiles } from "../quality/fix.mjs";
import { selectTargets } from "../quality/targets.mjs";
import { fixture } from "./quality-lint-pass-fixture.mjs";

const invocation = z.object({ entry: z.string(), args: z.array(z.string()) });
type Invocation = z.infer<typeof invocation>;

const observeTools = (context: TestContext): (() => Invocation[]) => {
  const spawned = context.mock.method(childProcess, "spawnSync");
  syncBuiltinESMExports();
  context.after(() => {
    spawned.mock.restore();
    syncBuiltinESMExports();
  });

  return () =>
    spawned.mock.calls.flatMap(({ arguments: args }) => {
      const input = args[2]?.input;
      return typeof input === "string" ? [invocation.parse(JSON.parse(input))] : [];
    });
};

const writes = ({ args }: Invocation): boolean =>
  args.includes("--fix") || args.includes("--write");

void test("directory discovery batches native tool calls independently of the file count", async (context) => {
  const { root, configure, write } = fixture(context);
  configure({ lint: { passes: [{ config: "lint.json" }, { config: "extra.json" }] } });
  const config = await loadConfig(root);
  const calls = observeTools(context);
  const counts: number[] = [];

  for (const count of [2, 12]) {
    const directory = `src/batch-${count}`;
    const files = Array.from(
      { length: count },
      (_, index) => `${directory}/${index}.mjs`
    ).toSorted();
    for (const file of files) {
      write(file, "export const value=1;\n");
    }
    const before = calls().length;
    const targets = selectTargets(root, config, { mode: "fix", paths: [directory] });
    assert.deepEqual(targets, { lint: files, format: files, full: false });
    const scans = calls().slice(before);
    counts.push(scans.length);
    assert.ok(scans.every((call) => !writes(call)));
  }

  assert.deepEqual(
    counts,
    [5, 5],
    "Each selection resolves two lint configs, discovers both passes and checks formatting."
  );
  assert.equal(calls().filter(({ args }) => args.includes("--print-config")).length, 4);
  assert.equal(calls().filter(({ args }) => args.includes("--debug")).length, 4);
});

void test("fix preflight batches native reads before every write for small and large selections", async (context) => {
  const { root, configure, read, write } = fixture(context);
  configure({ lint: { passes: [{ config: "lint.json" }, { config: "extra.json" }] } });
  const config = await loadConfig(root);
  const calls = observeTools(context);
  const counts: number[] = [];

  for (const count of [2, 12]) {
    const files = Array.from({ length: count }, (_, index) => `src/fix-${count}/${index}.mjs`);
    for (const file of files) {
      write(file, "export const value=1;\n");
    }
    const before = calls().length;
    fixFiles({
      root,
      config,
      peers: pkg.peerDependencies,
      targets: { lint: files, format: files, full: false },
    });
    const scans = calls().slice(before);
    const firstWrite = scans.findIndex(writes);
    assert.ok(firstWrite > 0);
    assert.ok(
      scans.slice(firstWrite).every(writes),
      "All native preflight must finish before writing."
    );
    counts.push(scans.slice(0, firstWrite).length);
    assert.equal(scans.filter(writes).length, 3);
    for (const file of files) {
      assert.equal(read(file), "export const value = 1;\n");
    }
  }

  assert.deepEqual(
    counts,
    [7, 7],
    "Each fix resolves two configs, discovers and checks both lint passes, and checks formatting."
  );
  assert.equal(calls().filter(({ args }) => args.includes("--print-config")).length, 4);
  const lintReads = calls().filter(
    ({ entry, args }) =>
      path.basename(path.dirname(entry)) === "bin" &&
      args.includes("--format") &&
      !writes({ entry, args })
  );
  assert.equal(lintReads.length, 4, "Each lint pass still runs its full native preflight.");
});
