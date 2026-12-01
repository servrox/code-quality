import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import manifest from "../package.json" with { type: "json" };
import { deadcode } from "../quality/graphs.mjs";
import { entryFor } from "../quality/suite.mjs";

/** @param {import("node:test").TestContext} context - Fixture lifetime. @param {Record<string, string>} files - Consumer files. */
const scan = (context, files) => {
  const root = mkdtempSync(path.join(tmpdir(), "knip-hint-source-"));
  context.after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(path.join(root, "src"));
  writeFileSync(path.join(root, "package.json"), '{"name":"hint-source","private":true}');
  writeFileSync(path.join(root, "src/index.ts"), "export const value = 1;\n");

  for (const [file, contents] of Object.entries(files)) {
    writeFileSync(path.join(root, file), contents);
  }

  return deadcode(root, entryFor("deadcode", manifest.peerDependencies), {}).findings;
};

void test("native Knip discovery points hints to the actual TypeScript configuration", (context) => {
  const findings = scan(context, {
    "knip.config.ts":
      'export default { entry: "src/index.ts", project: "src/**/*.ts", ignore: ["missing.ts"] };',
  });
  const hint = findings.find(({ rule }) => rule === "knip/ignore");
  assert.ok(hint);
  assert.equal(hint.file, "knip.config.ts");
});

void test("Knip package-entry hints retain their manifest source", (context) => {
  const findings = scan(context, {
    "package.json": '{"name":"hint-source","private":true,"main":"missing.js"}',
    "knip.json": '{"entry":"src/index.ts","project":"src/**/*.ts"}',
  });
  const hint = findings.find(({ rule }) => rule === "knip/package-entry");
  assert.ok(hint);
  assert.equal(hint.file, "package.json");
});
