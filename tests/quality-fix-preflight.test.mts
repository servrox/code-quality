import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";

import { scripts } from "../quality/setup.mjs";
import { fixture, lintGate, provider } from "./quality-lint-pass-fixture.mjs";

const exception = { exception: { owner: "test", reason: "Isolate lint", revisit: "After test" } };
const unformatted = "export const value=1;\n";

const typedFixture = (context: TestContext) => {
  const consumer = fixture(context);
  symlinkSync(path.join(provider, "node_modules"), path.join(consumer.root, "node_modules"), "dir");
  consumer.json("package.json", {
    name: "fix-preflight-test",
    private: true,
    type: "module",
    devDependencies: { "@servrox/code-quality": "latest" },
    scripts,
  });
  consumer.configure({
    roots: ["src", "typed"],
    lint: {
      passes: [
        { config: "lint.json", roots: ["src"] },
        { config: "extra.json", roots: ["typed"] },
      ],
    },
    deadcode: exception,
    duplicates: exception,
    architecture: exception,
  });
  consumer.json("extra.json", { options: { typeAware: true } });
  consumer.json("tsconfig.json", { include: ["typed"], compilerOptions: { strict: "invalid" } });
  consumer.write("src/index.mjs", unformatted);
  consumer.write("typed/index.ts", unformatted);
  return consumer;
};

for (const paths of [
  ["src/index.mjs", "typed/index.ts"],
  ["src", "typed"],
]) {
  void test(`invalid TypeScript configuration prevents every write for ${paths.join(" and ")}`, (context) => {
    const { read, run } = typedFixture(context);
    const result = run(["fix", "--", ...paths]);

    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.equal(read("src/index.mjs"), unformatted);
    assert.equal(read("typed/index.ts"), unformatted);
    assert.match(result.stderr, /configuration failures before fixing files/u);
    assert.match(result.stderr, /strict.*boolean/u);
  });
}

void test("an unclassified diagnostic in a lint-only pass blocks other fixes", (context) => {
  const { configure, write, read, run } = fixture(context);
  configure({
    roots: ["src", "broken"],
    lint: {
      passes: [
        { config: "lint.json", roots: ["src"] },
        { config: "extra.json", roots: ["broken"] },
      ],
    },
    format: { config: "fmt.json", roots: ["src"] },
  });
  write("src/index.mjs", unformatted);
  const broken = "export const value = ;\n";
  write("broken/index.mjs", broken);
  const result = run(["fix", "--", "src", "broken"]);

  assert.equal(result.status, 1, result.stdout || result.stderr);
  assert.equal(read("src/index.mjs"), unformatted);
  assert.equal(read("broken/index.mjs"), broken);
  assert.match(result.stderr, /unclassified Oxlint diagnostics before fixing files/u);
});

void test("ordinary diagnostics still allow native fixes and report remaining findings", (context) => {
  const { configure, json, write, read, run } = fixture(context);
  configure({ lint: { config: "lint.json" } });
  json("lint.json", { rules: { "prefer-const": "error", "no-debugger": "error" } });
  write("src/index.mjs", "let value=1;\ndebugger;\nexport {value};\n");
  const result = run(["fix", "--", "src/index.mjs"]);

  assert.equal(result.status, 1, result.stdout || result.stderr);
  assert.match(result.stdout, /no-debugger/u);
  assert.equal(read("src/index.mjs"), "const value = 1;\ndebugger;\nexport { value };\n");
});

void test("doctor rejects native type checking without its required type-aware setting", (context) => {
  const { configure, json, write, run } = typedFixture(context);
  write("src/index.mjs", "export const value = 1;\n");
  write("typed/index.ts", "export const value = 1;\n");
  json("tsconfig.json", { include: ["typed"], compilerOptions: { strict: true } });
  json("extra.json", { options: { typeCheck: true } });

  const doctor = run(["doctor", "--json"]);
  assert.equal(doctor.status, 1, doctor.stdout || doctor.stderr);
  assert.match(lintGate(doctor.stdout).error ?? "", /type checking requires type-aware linting/u);

  configure({
    roots: ["typed"],
    lint: { config: "extra.json", typeAware: true },
    deadcode: exception,
    duplicates: exception,
    architecture: exception,
  });
  const enabledBySuite = run(["check", "--json"]);
  assert.equal(enabledBySuite.status, 0, enabledBySuite.stdout || enabledBySuite.stderr);

  json("extra.json", { options: { typeAware: true, typeCheck: true } });
  configure({
    roots: ["typed"],
    lint: { config: "extra.json" },
    deadcode: exception,
    duplicates: exception,
    architecture: exception,
  });
  const enabledNatively = run(["check", "--json"]);
  assert.equal(enabledNatively.status, 0, enabledNatively.stdout || enabledNatively.stderr);
});
