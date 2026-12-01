import assert from "node:assert/strict";
import test from "node:test";

import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const source = "export const value = 1;\n";

void test("default discovery prunes dependency and nested output directories", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/ok.ts"] },
    "src/ok.ts": source,
    "src/dist/output.ts": source,
    "dist/output.ts": source,
    "node_modules/example/index.ts": source,
  });

  assert.deepEqual(coverage({ roots: ["."] }), []);
});

void test("coverage uses ignore patterns from an evaluated Oxlint config module", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/ok.ts"] },
    "oxlint.config.mjs": 'import base from "./oxlint.base.mjs";\nexport default { ...base };\n',
    "oxlint.base.mjs":
      'export default { ignorePatterns: ["src/generated/**", "src/ignored.ts"] };\n',
    "src/ok.ts": source,
    "src/ignored.ts": source,
    "src/generated/client.ts": source,
    "src/outside.ts": source,
  });
  const lines = coverage({ passes: [{ typeAware: true, config: "oxlint.config.mjs" }] });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /src\/outside\.ts/u);
});

void test("a custom ignore path and negation select the same files as Oxlint", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/ok.ts"] },
    ".lintignore": "src/*.ts\n!src/ok.ts\n!src/outside.ts\n",
    "src/ok.ts": source,
    "src/ignored.ts": source,
    "src/outside.ts": source,
  });
  const lines = coverage({ passes: [{ typeAware: true, ignorePath: ".lintignore" }] });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /src\/outside\.ts/u);
});

void test("native nested config ignores apply unless nested discovery is disabled", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/ok.ts"] },
    ".oxlintrc.json": { rules: {} },
    "src/nested/.oxlintrc.json": { ignorePatterns: ["outside.ts"] },
    "src/ok.ts": source,
    "src/nested/outside.ts": source,
  });

  assert.deepEqual(coverage(), []);
  const lines = coverage({ passes: [{ typeAware: true, disableNestedConfig: true }] });
  assert.match(lines.join("\n"), /src\/nested\/outside\.ts/u);
});

void test("only type-aware passes contribute files, with each pass's own ignores", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/ok.ts"] },
    "first.json": { ignorePatterns: ["src/outside.ts"] },
    "second.json": { rules: {} },
    "src/ok.ts": source,
    "src/outside.ts": source,
    "tests/syntax-only.ts": source,
  });
  const lines = coverage({
    passes: [
      { typeAware: true, config: "first.json" },
      { typeAware: true, config: "second.json" },
      { roots: ["tests"] },
    ],
  });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /src\/outside\.ts/u);
});

void test("an entirely ignored type-aware pass has no coverage failures", (context) => {
  const { coverage } = coverageFixture(context, {
    "oxlint.json": { ignorePatterns: ["src/**"] },
    "src/outside.ts": source,
  });

  assert.deepEqual(coverage({ passes: [{ typeAware: true, config: "oxlint.json" }] }), []);
});

void test("explicit JavaScript roots do not require a TypeScript project", (context) => {
  const { coverage } = coverageFixture(context, { "entry.mjs": source });

  assert.deepEqual(coverage({ roots: ["entry.mjs"] }), []);
});
