import assert from "node:assert/strict";
import { test } from "node:test";

import { createLintBaseline, findLintRegressions } from "../quality/lint-baseline.mjs";

for (const rule of [
  "modularity(no-reexports)",
  "modularity(no-pass-through-exports)",
  "modularity(no-uncountable-exports)",
  "eslint-js(no-restricted-syntax)",
  "oxlint(unclassified-diagnostic)",
  "typescript(tsconfig-error)",
]) {
  void test(`partitioned lint baselines cannot accept ${rule}`, () => {
    const finding = { file: "src/api.ts", rule, message: "Source change required.", value: 1 };
    const lint = { baseline: undefined, passes: [{ name: "core" }, { name: "policy" }] };
    const report = {
      passes: [
        { id: "core", checked: 1, findings: [] },
        { id: "policy", checked: 1, findings: [finding] },
      ],
    };
    assert.throws(() => createLintBaseline(report, lint), /before baselining/u);

    const key = JSON.stringify([finding.file, finding.rule, finding.message]);
    const editedBaseline = {
      version: 2,
      passes: {
        core: { version: 1, entries: {} },
        policy: { version: 1, entries: { [key]: [100] } },
      },
    };
    if (rule === "oxlint(unclassified-diagnostic)" || rule === "typescript(tsconfig-error)") {
      assert.throws(
        () => findLintRegressions(report, editedBaseline, lint),
        /Remove .* before using a baseline/u
      );
      return;
    }
    assert.deepEqual(findLintRegressions(report, editedBaseline, lint), [
      { ...finding, allowed: 0 },
    ]);
  });
}
