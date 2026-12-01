import assert from "node:assert/strict";
import test from "node:test";

import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const source = "export const value = 1;\n";

void test("coverage follows native root and inherited type-aware options", (context) => {
  const { coverage } = coverageFixture(context, {
    ".oxlintrc.json": { options: { typeAware: true } },
    "base.json": { options: { typeAware: true } },
    "inherited.json": { extends: ["./base.json"] },
    "typecheck.json": { options: { typeAware: true, typeCheck: true } },
    "base.mjs": "export default { options: { typeAware: true } };\n",
    "inherited.mjs": "import base from './base.mjs'; export default { extends: [base] };\n",
    "tsconfig.json": { files: ["src/covered.ts"] },
    "src/covered.ts": source,
    "src/outside.ts": source,
  });

  for (const config of [
    undefined,
    "base.json",
    "inherited.json",
    "inherited.mjs",
    "typecheck.json",
  ]) {
    assert.deepEqual(
      coverage({ passes: [{ config }] }),
      ["Type-aware lint includes src/outside.ts, which is outside tsconfig.json."],
      config ?? "<default>"
    );
  }
});

void test("native and suite type-aware precedence matches lint execution", (context) => {
  const { coverage } = coverageFixture(context, {
    "enabled.json": { options: { typeAware: true } },
    "disabled.json": { extends: ["./enabled.json"], options: { typeAware: false } },
    "src/outside.ts": source,
  });

  assert.deepEqual(coverage({ passes: [{ config: "disabled.json" }] }), []);
  for (const pass of [
    { config: "enabled.json", typeAware: false },
    { config: "disabled.json", typeAware: true },
  ]) {
    assert.deepEqual(coverage({ passes: [pass] }), [
      "Type-aware lint includes src/outside.ts, which has no tsconfig.json.",
    ]);
  }
});

void test("coverage applies each native type-aware pass's own roots and ignores", (context) => {
  const { coverage } = coverageFixture(context, {
    "typed.json": { options: { typeAware: true }, ignorePatterns: ["src/ignored.ts"] },
    "syntax.json": {},
    "tsconfig.json": { files: ["src/covered.ts"] },
    "src/covered.ts": source,
    "src/ignored.ts": source,
    "src/outside.ts": source,
    "tests/syntax-only.ts": source,
  });

  assert.deepEqual(
    coverage({
      passes: [
        { config: "typed.json", roots: ["src"] },
        { config: "syntax.json", roots: ["tests"] },
      ],
    }),
    ["Type-aware lint includes src/outside.ts, which is outside tsconfig.json."]
  );
});

void test("malformed inherited lint settings block coverage instead of silently opting out", (context) => {
  const { coverage } = coverageFixture(context, {
    "lint.json": { extends: ["./missing.json"] },
    "src/outside.ts": source,
  });

  assert.match(coverage({ passes: [{ config: "lint.json" }] }).join("\n"), /missing\.json/u);
});

void test("native type checking alone is rejected before inspecting TypeScript coverage", (context) => {
  const { coverage } = coverageFixture(context, {
    "typecheck.json": { options: { typeCheck: true } },
    "disabled.json": { extends: ["./typecheck.json"], options: { typeAware: false } },
    "src/outside.ts": source,
  });

  for (const config of ["typecheck.json", "disabled.json"]) {
    assert.match(
      coverage({ passes: [{ config }] }).join("\n"),
      /type checking requires type-aware linting/u
    );
  }
});
