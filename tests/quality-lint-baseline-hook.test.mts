import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createLintBaseline,
  findLintRegressions,
  validateLintBaseline,
} from "../quality/lint-baseline.mjs";

const lint = { passes: [{ config: "first.json" }, { config: "second.json" }] };

void test("doctor validation rejects a malformed allowance in any lint partition", () => {
  assert.throws(() =>
    validateLintBaseline(
      {
        version: 2,
        passes: {
          "first.json": { version: 1, entries: {} },
          "second.json": { version: 1, entries: { invalid: [-1] } },
        },
      },
      lint
    )
  );
  assert.throws(() => validateLintBaseline({ version: 3, passes: {} }, lint));
  assert.throws(() => validateLintBaseline({ version: 2 }, lint));
});

void test("doctor validation accepts partitioned baselines and single-pass legacy baselines", () => {
  assert.doesNotThrow(() =>
    validateLintBaseline(
      { version: 2, passes: { "first.json": { version: 1, entries: {} } } },
      lint
    )
  );
  assert.doesNotThrow(() =>
    validateLintBaseline({ version: 1, entries: {} }, { passes: [{ config: "first.json" }] })
  );
  assert.throws(() => validateLintBaseline({ version: 1, entries: {} }, lint), /multiple passes/u);
});

void test("partitioning preserves always-blocking diagnostic rule and message fields", () => {
  const finding = {
    file: "src/index.mjs",
    rule: "eslint-js(no-restricted-syntax)",
    message: "Wildcard exports are restricted to explicit package entrypoints.",
    value: 1,
  };
  const report = { passes: [{ id: "first.json", checked: 1, findings: [finding] }] };
  const key = JSON.stringify([finding.file, finding.rule, finding.message]);
  const baseline = {
    version: 2,
    passes: { "first.json": { version: 1, entries: { [key]: [999] } } },
  };
  assert.deepEqual(findLintRegressions(report, baseline, lint), [{ ...finding, allowed: 0 }]);
  assert.throws(() => createLintBaseline(report, lint), /uncountable module syntax/u);
});

void test("a missing pass partition grants no ordinary diagnostic allowance", () => {
  const finding = {
    file: "src/index.mjs",
    rule: "eslint(max-lines)",
    message: "File has too many lines (<value>).",
    value: 400,
  };
  const report = { passes: [{ id: "second.json", checked: 1, findings: [finding] }] };
  const baseline = { version: 2, passes: { "first.json": { version: 1, entries: {} } } };
  assert.deepEqual(findLintRegressions(report, baseline, lint), [{ ...finding, allowed: 0 }]);
});

void test("doctor rejects stored analyzer failures in every lint partition", () => {
  const key = '["tsconfig.json","typescript(tsconfig-error)","Invalid tsconfig"]';

  assert.throws(
    () =>
      validateLintBaseline(
        {
          version: 2,
          passes: {
            "first.json": { version: 1, entries: {} },
            "removed.json": { version: 1, entries: { [key]: [100] } },
          },
        },
        lint
      ),
    /configuration.*baseline/u
  );
});

void test("binding-aware uncountable export findings always block", () => {
  const finding = {
    file: "src/index.cjs",
    rule: "modularity(no-uncountable-exports)",
    message: "Export a statically countable object literal from CommonJS modules.",
    value: 1,
  };
  const report = { passes: [{ id: "first.json", checked: 1, findings: [finding] }] };
  const key = JSON.stringify([finding.file, finding.rule, finding.message]);
  const baseline = {
    version: 2,
    passes: {
      "first.json": { version: 1, entries: { [key]: [100] } },
    },
  };

  assert.deepEqual(findLintRegressions(report, baseline, lint), [{ ...finding, allowed: 0 }]);
  assert.throws(() => createLintBaseline(report, lint), /uncountable module syntax/u);
});
