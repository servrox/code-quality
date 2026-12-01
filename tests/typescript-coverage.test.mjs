import assert from "node:assert/strict";
import test from "node:test";

import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const source = "export const value = 1;\n";

void test("coverage reports selected sources outside the nearest project", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src"], exclude: ["src/hidden.ts"] },
    "src/ok.ts": source,
    "src/hidden.ts": source,
    "tests/outside.ts": source,
  });
  const lines = coverage({ roots: ["src", "tests"] });

  assert.equal(lines.length, 2);
  assert.ok(lines.some((line) => line.includes("tests/outside.ts")));
  assert.ok(lines.some((line) => line.includes("src/hidden.ts")));
  assert.deepEqual(coverage({ passes: [{}] }), []);
});

void test("coverage resolves inherited includes relative to the declaring config", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { extends: "./configs/base.json" },
    "configs/base.json": { include: ["../src"] },
    "src/ok.ts": source,
    "tests/outside.ts": source,
  });
  const lines = coverage({ roots: ["src", "tests"] });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /tests\/outside\.ts/u);
});

void test("coverage resolves inherited excludes with child includes", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { extends: "./configs/base.json", include: ["src"] },
    "configs/base.json": { exclude: ["../src/hidden"] },
    "src/ok.ts": source,
    "src/hidden/outside.ts": source,
  });

  assert.match(coverage().join("\n"), /src\/hidden\/outside\.ts/u);
});

void test("child include and exclude settings replace inherited settings", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": {
      extends: "./configs/base.json",
      include: ["src"],
      exclude: [],
    },
    "configs/base.json": { include: ["../other"], exclude: ["../src"] },
    "src/ok.ts": source,
  });

  assert.deepEqual(coverage(), []);
});

void test("coverage includes files explicitly listed despite include and exclude", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": {
      files: ["tests/covered.ts"],
      include: ["src"],
      exclude: ["tests"],
    },
    "src/ok.ts": source,
    "tests/covered.ts": source,
  });

  assert.deepEqual(coverage({ roots: ["src", "tests"] }), []);
});

void test("a files-only project does not cover unlisted source files", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { files: ["src/ok.ts"] },
    "src/ok.ts": source,
    "src/outside.ts": source,
  });

  assert.match(coverage().join("\n"), /src\/outside\.ts/u);
});

void test("an explicit empty include does not become unrestricted coverage", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: [] },
    "src/outside.ts": source,
  });

  assert.match(coverage().join("\n"), /src\/outside\.ts/u);
});

void test("coverage includes imported members excluded from root discovery", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": {
      include: ["src"],
      exclude: ["shared"],
      compilerOptions: { paths: { "@shared/*": ["./shared/*"] } },
    },
    "src/index.ts": 'import { value } from "@shared/value";\nconsole.log(value);\n',
    "shared/value.ts": source,
    "shared/outside.ts": source,
  });
  const lines = coverage({ roots: ["src", "shared"] });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /shared\/outside\.ts/u);
});

void test("solution coverage follows referenced configs and still detects uncovered files", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { files: [], references: [{ path: "./configs/tsconfig.app.json" }] },
    "configs/tsconfig.app.json": {
      compilerOptions: { composite: true },
      files: [],
      references: [{ path: "../app" }],
    },
    "app/tsconfig.json": { compilerOptions: { composite: true }, include: ["../src"] },
    "src/ok.ts": source,
    "tests/outside.ts": source,
  });
  const lines = coverage({ roots: ["src", "tests"] });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /tests\/outside\.ts/u);
});

void test("coverage accepts native JSONC block comments and trailing commas", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": '{ /* block */\n // line\n "include": ["src",],\n}\n',
    "src/ok.ts": source,
  });

  assert.deepEqual(coverage(), []);
});

void test("TypeScript question wildcards select covered files", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/a?.ts"] },
    "src/a1.ts": source,
    "src/outside.ts": source,
  });
  const lines = coverage();

  assert.equal(lines.length, 1);
  assert.match(lines[0], /src\/outside\.ts/u);
});

void test("TypeScript includes treat route brackets as literal path characters", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { include: ["src/[id]/*.ts"] },
    "src/[id]/index.ts": source,
  });

  assert.deepEqual(coverage(), []);
});

void test("a malformed config reports one actionable error instead of every source", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": '{ "include": [',
    "src/one.ts": source,
    "src/two.ts": source,
  });
  const lines = coverage();

  assert.equal(lines.length, 1);
  assert.match(lines[0], /tsconfig\.json/u);
  assert.doesNotMatch(lines[0], /outside/u);
});

void test("missing extended configs block coverage instead of accepting every file", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { extends: "./missing.json" },
    "src/one.ts": source,
    "src/two.ts": source,
  });
  const lines = coverage();

  assert.equal(lines.length, 1);
  assert.match(lines[0], /missing\.json/u);
});

void test("missing referenced configs produce a coverage error", (context) => {
  const { coverage } = coverageFixture(context, {
    "tsconfig.json": { files: [], references: [{ path: "./missing" }] },
    "src/one.ts": source,
  });

  assert.match(coverage().join("\n"), /missing/u);
});
