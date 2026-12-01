import assert from "node:assert/strict";
import { test } from "node:test";

import { fixture, lintGate } from "./quality-lint-pass-fixture.mjs";

const before = `export const callbacks = [
  () => {
    console.log(1);
    console.log(2);
    return 3;
  },
];
`;
const callback = "  () => {\n    console.log(1);\n\n    return 3;\n  },\n";
const after = `export const callbacks = [\n${callback}${callback}];\n`;

/** @param {import("node:test").TestContext} context - Fixture lifecycle. */
const overlapping = (context) => {
  const consumer = fixture(context);
  consumer.write("src/index.mjs", before);
  consumer.json("all-lines.json", {
    rules: { "max-lines-per-function": ["error", { max: 4, skipBlankLines: false }] },
  });
  consumer.json("nonblank-lines.json", {
    rules: { "max-lines-per-function": ["error", { max: 4, skipBlankLines: true }] },
  });
  const passes = [{ config: "all-lines.json" }, { config: "nonblank-lines.json" }];
  consumer.configure({ lint: { baseline: "baseline.json", passes } });
  const created = consumer.run(["baseline", "create", "lint"]);
  assert.equal(created.status, 0, created.stderr);
  return { ...consumer, passes };
};

void test("a lint pass cannot borrow a different pass's allowance", (context) => {
  const { write, run } = overlapping(context);
  write("src/index.mjs", after);
  const result = run(["check", "--json"]);
  const gate = lintGate(result.stdout);
  assert.equal(gate.status, "failed", result.stdout);
  assert.equal(result.status, 1);
  assert.equal(gate.regressions?.length, 1);
  assert.equal(gate.regressions[0].rule, "eslint(max-lines-per-function)");
});

void test("pruning cannot accept an increase in one lint pass", (context) => {
  const { write, read, run } = overlapping(context);
  const baseline = read("baseline.json");
  write("src/index.mjs", after);
  const result = run(["baseline", "prune", "lint"]);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /regressions/u);
  assert.equal(read("baseline.json"), baseline);
});

void test("multipass checks and prune reject old pooled version 1 baselines", (context) => {
  const { json, read, run } = overlapping(context);
  const key = JSON.stringify([
    "src/index.mjs",
    "eslint(max-lines-per-function)",
    "The function has too many lines (<value>). Maximum allowed is 4.",
  ]);
  json("baseline.json", { version: 1, entries: { [key]: [5, 5] } });
  const baseline = read("baseline.json");
  const result = run(["report", "--json", "--", "src/index.mjs"]);
  assert.equal(result.status, 1, result.stdout);
  assert.equal(lintGate(result.stdout).status, "blocked");
  assert.match(lintGate(result.stdout).error ?? "", /version 1.*multiple passes/iu);
  assert.equal(run(["baseline", "prune", "lint"]).status, 1);
  assert.equal(read("baseline.json"), baseline);
});

void test("pass reordering and equivalent config paths preserve their own budgets", (context) => {
  const { configure, read, run } = overlapping(context);
  const baseline = read("baseline.json");
  configure({
    lint: {
      baseline: "baseline.json",
      passes: [{ config: "./nonblank-lines.json" }, { config: "./all-lines.json" }],
    },
  });
  const result = run(["report", "--json", "--", "src/index.mjs"]);
  const gate = lintGate(result.stdout);
  assert.equal(gate.status, "baseline", result.stdout);
  assert.equal(gate.regressions?.length, 0);
  assert.equal(run(["baseline", "prune", "lint"]).status, 0);
  assert.equal(read("baseline.json"), baseline);
});

void test("a new pass receives no allowance from a removed pass", (context) => {
  const { configure, json, run } = overlapping(context);
  json("replacement.json", {
    rules: { "max-lines-per-function": ["error", { max: 4, skipBlankLines: false }] },
  });
  configure({
    lint: {
      baseline: "baseline.json",
      passes: [{ config: "replacement.json" }, { config: "nonblank-lines.json" }],
    },
  });
  const result = run(["report", "--json", "--", "src/index.mjs"]);
  assert.equal(lintGate(result.stdout).status, "failed", result.stdout);
  assert.equal(lintGate(result.stdout).regressions?.length, 1);
});

void test("single-pass version 1 baselines remain readable and prunable", (context) => {
  const { write, json, run, read } = fixture(context);
  json("lint.json", { rules: { "max-lines": ["error", { max: 1 }] } });
  write("src/index.mjs", "export const first = 1;\nexport const second = 2;\n");
  json("baseline.json", {
    version: 1,
    entries: {
      '["src/index.mjs","eslint(max-lines)","File has too many lines (<value>)."]': [2],
    },
  });
  const result = run(["report", "--json", "--", "src/index.mjs"]);
  assert.equal(lintGate(result.stdout).status, "baseline", result.stdout);
  write("src/index.mjs", "export const first = 1;\n");
  assert.equal(run(["baseline", "prune", "lint"]).status, 0);
  assert.deepEqual(JSON.parse(read("baseline.json")), { version: 1, entries: {} });
});

void test("duplicate pass IDs fail before any fixes are written", (context) => {
  const { configure, write, read, run } = fixture(context);
  const source = "export const value=1;\n";
  write("src/index.mjs", source);
  configure({ lint: { passes: [{ config: "lint.json" }, { config: "./lint.json" }] } });
  const result = run(["fix", "--scope", "selected"]);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /unique.*pass|duplicate.*pass/iu);
  assert.equal(read("src/index.mjs"), source);
});

void test("explicit unique names support same-config passes with separate allowances", (context) => {
  const { configure, json, run } = fixture(context);
  configure({
    lint: {
      baseline: "baseline.json",
      passes: [
        { name: "first", config: "lint.json" },
        { name: "second", config: "lint.json" },
      ],
    },
  });
  json("baseline.json", {
    version: 2,
    passes: { first: { version: 1, entries: {} }, second: { version: 1, entries: {} } },
  });
  const result = run(["report", "--json", "--", "src/index.mjs"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.deepEqual(
    lintGate(result.stdout).passes?.map(({ id }) => id),
    ["first", "second"]
  );
});
