import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { parseJsonc, typeAwareCoverage } from "../quality/typescript-coverage.mjs";

/** @param {import("node:test").TestContext} context - Fixture cleanup context. */
const directory = (context) => {
  const root = mkdtempSync(path.join(tmpdir(), "quality-tsconfig-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });

  return root;
};

void test("JSON with comments and a trailing comma parses", () => {
  assert.deepEqual(parseJsonc('{\n  // kept\n  "include": ["src/**/*.ts"],\n}\n'), {
    include: ["src/**/*.ts"],
  });
});

void test("type-aware lint reports files the nearest tsconfig does not include", (context) => {
  const root = directory(context);
  mkdirSync(path.join(root, "src"));
  mkdirSync(path.join(root, "tests"));
  writeFileSync(path.join(root, "src", "ok.ts"), "export const ok = 1;\n");
  writeFileSync(path.join(root, "tests", "outside.ts"), "export const outside = 1;\n");
  writeFileSync(
    path.join(root, "tsconfig.json"),
    '{ "include": ["src/**/*.ts"], "exclude": ["src/hidden.ts"] }\n'
  );
  writeFileSync(path.join(root, "src", "hidden.ts"), "export const hidden = 1;\n");

  const config = {
    roots: ["."],
    lint: { passes: [{ typeAware: true }] },
  };
  const lines = typeAwareCoverage(root, config);

  assert.equal(
    lines.some((line) => line.includes("tests/outside.ts")),
    true
  );
  assert.equal(
    lines.some((line) => line.includes("src/hidden.ts")),
    true
  );
  assert.equal(
    lines.some((line) => line.includes("src/ok.ts")),
    false
  );
  assert.deepEqual(typeAwareCoverage(root, { roots: ["."], lint: { passes: [{}] } }), []);
});
