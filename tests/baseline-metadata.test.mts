import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";

import { createBaseline, findRegressions } from "../src/baseline.mjs";
import { fixture } from "./quality-lint-pass-fixture.mjs";

const occurrence = (value: number, line: number) => ({
  file: "src/source.ts",
  rule: "eslint(max-lines-per-function)",
  message: "Function has too many lines (<value>).",
  value,
  rawMessage: `Function has too many lines (${value}).`,
  help: `Shorten the function starting at line ${line}.`,
  location: { line, column: 1 },
});

void test("numeric and duplicate-count regressions retain the matching occurrence metadata", () => {
  const baseline = createBaseline([occurrence(7, 1), occurrence(10, 2), occurrence(8, 3)]);
  const extraSmall = occurrence(6, 10);
  const increased = occurrence(12, 20);
  const accepted = occurrence(8, 30);
  const firstEqual = occurrence(7, 40);
  const extraEqual = occurrence(7, 50);
  const findings = [extraSmall, increased, accepted, firstEqual, extraEqual];

  assert.deepEqual(findRegressions(findings, baseline), [
    { ...increased, allowed: 10 },
    { ...extraEqual, allowed: 0 },
    { ...extraSmall, allowed: 0 },
  ]);
  assert.deepEqual(findings, [extraSmall, increased, accepted, firstEqual, extraEqual]);
});

void test("blocking diagnostics keep metadata and precede the sorted ordinary findings", () => {
  const first = { ...occurrence(1, 1), file: "a.ts" };
  const last = { ...occurrence(1, 2), file: "z.ts" };
  const failure = {
    ...occurrence(1, 3),
    rule: "typescript(tsconfig-error)",
    file: "tsconfig.json",
    message: "Invalid tsconfig",
    rawMessage: "Invalid tsconfig",
    help: "Compiler option 'strict' requires a value of type boolean.",
  };

  assert.deepEqual(findRegressions([last, failure, first], createBaseline([])), [
    { ...failure, allowed: 0 },
    { ...first, allowed: 0 },
    { ...last, allowed: 0 },
  ]);
});

const finding = z.object({
  file: z.string(),
  rule: z.string(),
  message: z.string(),
  value: z.number(),
  rawMessage: z.string(),
  help: z.string(),
  location: z.object({ line: z.number(), column: z.number() }),
});

const report = z.object({
  gates: z.array(
    z.object({
      name: z.string(),
      findings: z.array(finding).optional(),
      regressions: z.array(finding.extend({ allowed: z.number() })).optional(),
    })
  ),
});

void test("baseline-backed checks retain native help in JSON and text output", (context) => {
  const { configure, json, write, run } = fixture(context);
  const exception = { exception: { owner: "test", reason: "Isolate lint", revisit: "After test" } };
  configure({ deadcode: exception, duplicates: exception, architecture: exception });
  json("baseline.json", createBaseline([]));
  write("src/index.mjs", "debugger;\nexport const value = 1;\n");

  const result = run(["check", "--json"]);
  assert.equal(result.status, 1, result.stdout || result.stderr);
  const lint = report.parse(JSON.parse(result.stdout)).gates.find(({ name }) => name === "lint");
  assert.ok(lint, result.stdout);
  assert.equal(lint.findings?.length, 1);
  assert.deepEqual(
    lint.regressions,
    lint.findings?.map((diagnostic) => ({ ...diagnostic, allowed: 0 }))
  );
  assert.equal(lint.regressions?.[0]?.help, "Remove the debugger statement");
  const text = run(["check"]);
  assert.equal(text.status, 1, text.stdout || text.stderr);
  assert.match(text.stdout, /Remove the debugger statement/u);
});
