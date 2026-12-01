import assert from "node:assert/strict";
import { existsSync, symlinkSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { scripts } from "../quality/setup.mjs";
import { fixture, lintGate, provider } from "./quality-lint-pass-fixture.mjs";

const exception = { exception: { owner: "test", reason: "Isolate lint", revisit: "After test" } };
const invalid = "export const value = <number>1;\n";
const repaired = "export const value = 1;\n";

for (const [file, source, rule] of [
  ["invalid.mts", invalid, "TS(7059)"],
  ["invalid.mts", "export const identity = <T>(value: T) => value;\n", "TS(7060)"],
  ["invalid.mjs", "export const value = 1 as number;\n", "TS(8016)"],
]) {
  void test(`${rule} parser failures cannot create a lint baseline`, (context) => {
    const { root, write, run } = fixture(context);
    write(`src/${file}`, source);
    const reported = run(["check", "--json", "--", `src/${file}`]);
    assert.equal(
      lintGate(reported.stdout).findings?.some((finding) => finding.rule === rule),
      true
    );

    const created = run(["baseline", "create", "lint"]);
    assert.equal(created.status, 1, created.stdout || created.stderr);
    assert.match(created.stderr, /parser diagnostics before baselining/u);
    assert.equal(existsSync(path.join(root, "baseline.json")), false);
  });
}

void test("coded parser failures prevent pruning and preserve the existing baseline", (context) => {
  const { json, write, read, run } = fixture(context);
  json("baseline.json", { version: 1, entries: {} });
  const before = read("baseline.json");
  write("src/invalid.mts", invalid);

  const pruned = run(["baseline", "prune", "lint"]);
  assert.equal(pruned.status, 1, pruned.stdout || pruned.stderr);
  assert.match(pruned.stderr, /Resolve outstanding lint regressions before pruning/u);
  assert.equal(read("baseline.json"), before);
});

void test("stored coded parser allowances block check and doctor after source is repaired", (context) => {
  const { configure, json, write, run } = fixture(context);
  configure({ deadcode: exception, duplicates: exception, architecture: exception });
  json("package.json", { name: "stored-parser-test", private: true, type: "module", scripts });
  write("src/invalid.mts", repaired);
  const identity = JSON.stringify([
    "src/invalid.mts",
    "TS(7059)",
    "This syntax is reserved in files with the .mts or .cts extension. Use an `as` expression instead.",
  ]);
  json("baseline.json", { version: 1, entries: { [identity]: [100] } });

  for (const command of ["check", "doctor"]) {
    const result = run([command, "--json"]);
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.equal(lintGate(result.stdout).status, "blocked", result.stdout);
    assert.match(lintGate(result.stdout).error ?? "", /parser diagnostics.*baseline/u);
  }
});

void test("a coded parser failure in a lint-only pass prevents every fix", (context) => {
  const { configure, json, write, read, run } = fixture(context);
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
  json("lint.json", { rules: { "prefer-const": "error" } });
  const unformatted = "let value=1;\nexport {value};\n";
  write("src/index.mjs", unformatted);
  write("broken/invalid.mts", invalid);

  const result = run(["fix", "--", "src", "broken"]);
  assert.equal(result.status, 1, result.stdout || result.stderr);
  assert.match(result.stderr, /parser diagnostics before fixing files/u);
  assert.equal(read("src/index.mjs"), unformatted);
  assert.equal(read("broken/invalid.mts"), invalid);
});

void test("native type errors and type-aware rule findings remain eligible lint debt", (context) => {
  const { root, configure, json, write, read, run } = fixture(context);
  symlinkSync(path.join(provider, "node_modules"), path.join(root, "node_modules"), "dir");
  configure({ deadcode: exception, duplicates: exception, architecture: exception });
  json("lint.json", {
    options: { typeAware: true, typeCheck: true },
    plugins: ["typescript"],
    rules: { "typescript/no-floating-promises": "error" },
  });
  json("tsconfig.json", { compilerOptions: { strict: true, noEmit: true }, include: ["src"] });
  write("src/typed.ts", "export const value: string = 1;\nPromise.resolve(value);\n");

  const created = run(["baseline", "create", "lint"]);
  assert.equal(created.status, 0, created.stdout || created.stderr);
  assert.match(read("baseline.json"), /typescript\(TS2322\)/u);
  assert.match(read("baseline.json"), /typescript\(no-floating-promises\)/u);
  const checked = run(["check", "--json"]);
  assert.equal(checked.status, 0, checked.stdout || checked.stderr);
  assert.equal(lintGate(checked.stdout).status, "baseline");
});
