import assert from "node:assert/strict";
import test from "node:test";

import { createBaseline, findRegressions, normalizeKnip, normalizeLint } from "../src/baseline.mjs";

const diagnostic = (message: string, code = "eslint(max-lines)", filename = "apps/a.ts") => ({
  message,
  code,
  filename,
  severity: "error",
});

const findings = (...items: ReturnType<typeof diagnostic>[]) =>
  normalizeLint({ diagnostics: items, number_of_files: 1 });

void test("legacy file length may shrink but must not grow", () => {
  const baseline = createBaseline(findings(diagnostic("File has too many lines (450).")));
  assert.equal(
    findRegressions(findings(diagnostic("File has too many lines (400).")), baseline).length,
    0
  );
  assert.equal(
    findRegressions(findings(diagnostic("File has too many lines (451).")), baseline).length,
    1
  );
});

void test("new files and extra findings cannot borrow another file's budget", () => {
  const item = diagnostic(
    "Maximum 8 top-level functions per file.",
    "eslint-js(no-restricted-syntax)"
  );
  const baseline = createBaseline(findings(item));
  assert.equal(findRegressions(findings(item, item), baseline).length, 1);
  assert.equal(findRegressions(findings({ ...item, filename: "apps/new.ts" }), baseline).length, 1);
});

void test("uncountable module syntax cannot be accepted by a baseline refresh", () => {
  const items = findings(
    diagnostic(
      "Export one symbol per statement outside explicit package entrypoints.",
      "eslint-js(no-restricted-syntax)"
    )
  );
  assert.throws(() => createBaseline(items), /uncountable module syntax/u);
});

void test("regression checks report uncountable syntax alongside budget increases", () => {
  const [grouped, wildcard, longer] = findings(
    diagnostic(
      "Export one symbol per statement outside explicit package entrypoints.",
      "eslint-js(no-restricted-syntax)"
    ),
    diagnostic(
      "Wildcard exports are restricted to explicit package entrypoints.",
      "eslint-js(no-restricted-syntax)",
      "apps/b.ts"
    ),
    diagnostic("File has too many lines (451).")
  );
  const baseline = createBaseline(findings(diagnostic("File has too many lines (450).")));

  for (const item of [grouped, wildcard]) {
    const key = JSON.stringify([item.file, item.rule, item.message]);

    baseline.entries[key] = [100];
  }

  assert.deepEqual(findRegressions([grouped, wildcard, longer], baseline), [
    { ...grouped, allowed: 0 },
    { ...wildcard, allowed: 0 },
    { ...longer, allowed: 450 },
  ]);
});

void test("named complexity and cognitive complexity compare numeric values", () => {
  for (const [code, before, improved, worsened] of [
    [
      "eslint(complexity)",
      "function `parse` has a complexity of 12. Maximum allowed is 8.",
      "function `parse` has a complexity of 9. Maximum allowed is 8.",
      "function `parse` has a complexity of 13. Maximum allowed is 8.",
    ],
    [
      "sonarjs(cognitive-complexity)",
      "Refactor this function to reduce its Cognitive Complexity from 16 to the 10 allowed.",
      "Refactor this function to reduce its Cognitive Complexity from 11 to the 10 allowed.",
      "Refactor this function to reduce its Cognitive Complexity from 17 to the 10 allowed.",
    ],
  ]) {
    const baseline = createBaseline(findings(diagnostic(before, code)));
    assert.equal(findRegressions(findings(diagnostic(improved, code)), baseline).length, 0);
    assert.equal(findRegressions(findings(diagnostic(worsened, code)), baseline).length, 1);
  }
});

void test("source line movement does not create a different Sonar duplicate finding", () => {
  const code = "sonarjs(no-identical-functions)";
  const baseline = createBaseline(findings(diagnostic("Identical to the one on line 12.", code)));
  assert.equal(
    findRegressions(findings(diagnostic("Identical to the one on line 24.", code)), baseline)
      .length,
    0
  );
});

void test("malformed reports and unclassified diagnostics fail closed", () => {
  assert.throws(() => normalizeLint({}));
  assert.throws(() =>
    normalizeLint({ number_of_files: 1, diagnostics: [{ message: "Failed to load plugin" }] })
  );
  assert.throws(() => normalizeLint({ number_of_files: 0, diagnostics: [] }));
  assert.throws(() => findings(diagnostic("Parser failed", "oxc")));
  assert.throws(() => findRegressions([], { version: 1, entries: { invalid: [-1] } }));
});

void test("analyzer configuration failures cannot be baseline debt", () => {
  const [failure] = findings(
    diagnostic("Invalid tsconfig", "typescript(tsconfig-error)", "tsconfig.json")
  );

  assert.throws(() => createBaseline([failure]), /configuration.*before baselining/u);
  assert.deepEqual(findRegressions([failure], createBaseline([])), [{ ...failure, allowed: 0 }]);
});

void test("existing baselines cannot conceal analyzer failures even without current findings", () => {
  for (const code of ["typescript(tsconfig-error)", "oxlint(unclassified-diagnostic)"]) {
    const [failure] = findings(diagnostic("Analyzer failed", code, "tsconfig.json"));
    const key = JSON.stringify([failure.file, failure.rule, failure.message]);
    const baseline = { version: 1, entries: { [key]: [100] } };

    assert.throws(() => findRegressions([], baseline), /before using.*baseline/u);
    assert.throws(() => findRegressions([failure], baseline), /before using.*baseline/u);
  }
});

void test("ordinary TypeScript code findings remain baselineable", () => {
  const items = findings(
    diagnostic("Promises must be awaited.", "typescript(no-floating-promises)"),
    diagnostic("Unsafe assignment of an any value.", "typescript(no-unsafe-assignment)")
  );

  assert.deepEqual(findRegressions(items, createBaseline(items)), []);
});

void test("depth and nested callback budgets compare their numbers", () => {
  for (const [code, before, improved, worsened] of [
    [
      "eslint(max-depth)",
      "Blocks are nested too deeply (5).",
      "Blocks are nested too deeply (4).",
      "Blocks are nested too deeply (6).",
    ],
    [
      "eslint(max-nested-callbacks)",
      "Too many nested callbacks (5).",
      "Too many nested callbacks (4).",
      "Too many nested callbacks (6).",
    ],
  ]) {
    const baseline = createBaseline(findings(diagnostic(before, code)));
    assert.equal(findRegressions(findings(diagnostic(improved, code)), baseline).length, 0);
    assert.equal(findRegressions(findings(diagnostic(worsened, code)), baseline).length, 1);
  }
});

void test("Knip unused files and nested duplicate groups count; CODEOWNERS does not", () => {
  const actual = normalizeKnip({
    issues: [
      {
        file: "apps/new.ts",
        owners: [{ name: "@maintainer" }],
        files: [{ name: "apps/new.ts" }],
        exports: [],
        duplicates: [[{ name: "first" }, { name: "second" }]],
      },
    ],
  });
  assert.equal(actual.length, 3);
  assert.equal(findRegressions(actual, createBaseline([])).length, 3);
  assert.throws(() => normalizeKnip({ issues: [{ file: "apps/a.ts", exports: [{}] }] }));
});

void test("Knip members cannot borrow another namespace's allowance", () => {
  const before = normalizeKnip({
    issues: [{ file: "src/values.ts", enumMembers: [{ namespace: "First", name: "Unused" }] }],
  });
  const after = normalizeKnip({
    issues: [{ file: "src/values.ts", enumMembers: [{ namespace: "Second", name: "Unused" }] }],
  });

  assert.equal(findRegressions(before, createBaseline(before)).length, 0);
  assert.equal(findRegressions(after, createBaseline(before)).length, 1);
  assert.equal(before[0]?.message, 'First["Unused"]');
  assert.equal(after[0]?.message, 'Second["Unused"]');
});

void test("Knip configuration hints are dead-code findings", () => {
  const hints = normalizeKnip(
    { files: [], issues: [] },
    {
      configurationHints: [
        { type: "ignore", identifier: "src/used.ts", workspaceName: "app", reason: "no-issues" },
      ],
      configFile: "knip.json",
    }
  );

  assert.equal(hints.length, 1);
  assert.equal(hints[0]?.rule, "knip/ignore");
  assert.equal(hints[0]?.file, "knip.json");
  assert.equal(hints[0]?.message, "app src/used.ts (no-issues)");
  assert.equal(findRegressions(hints, createBaseline([])).length, 1);
});

void test("Knip import aliases do not change exported symbol identities", () => {
  for (const rule of ["exports", "types", "nsExports", "nsTypes"]) {
    const before = normalizeKnip({
      issues: [{ file: "src/values.ts", [rule]: [{ namespace: "Before", name: "unused" }] }],
    });
    const after = normalizeKnip({
      issues: [{ file: "src/values.ts", [rule]: [{ namespace: "After", name: "unused" }] }],
    });

    assert.equal(findRegressions(after, createBaseline(before)).length, 0, rule);
    assert.equal(after[0]?.message, "unused", rule);
  }
});
