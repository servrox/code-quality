import assert from "node:assert/strict";
import test from "node:test";

import core from "../oxlint/core.mjs";
import { lintFixture } from "./helpers.mjs";

const { rules } = core;

void test("the core preset keeps one promise rule and allows an explicit undefined arrow", () => {
  assert.equal(rules["require-await"], "off");
  assert.deepEqual(rules["unicorn/no-useless-undefined"], [
    "error",
    { checkArguments: false, checkArrowFunctionBody: false },
  ]);
});

void test("an async function that returns a promise is not also failed by require-await", () => {
  const findings = lintFixture(
    "export const load = async () => {\n  return Promise.resolve(1);\n};\n",
    "example.ts",
    "core",
    { correctness: "on" }
  );

  assert.equal(
    findings.some((finding) => finding.rule.includes("require-await")),
    false
  );
});

void test("an arrow may return undefined, and a block return still may not", () => {
  const arrow = lintFixture("export const empty = () => undefined;\n", "example.ts", "core", {
    correctness: "on",
  });
  const block = lintFixture(
    "export const explicit = () => {\n  return undefined;\n};\n",
    "example.ts",
    "core",
    { correctness: "on" }
  );

  assert.equal(
    arrow.some((finding) => finding.rule.includes("no-useless-undefined")),
    false
  );
  assert.equal(
    block.some((finding) => finding.rule.includes("no-useless-undefined")),
    true
  );
});
