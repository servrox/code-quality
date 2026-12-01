import assert from "node:assert/strict";
import test from "node:test";

import { createBaseline, findRegressions } from "../src/baseline.mjs";
import { lintFixture } from "./helpers.mjs";

void test("locally bound CommonJS names do not restrict ordinary object writes", () => {
  for (const source of [
    'function addColumn(exports) { exports.name = "Export CSV"; }',
    'const exports = {}; exports["name"] = "Export CSV";',
    "function replace(module) { module.exports = api; }",
    'function replace(module) { module["exports"] = { a, b, c, d, e, f }; }',
    "function extend(module) { module.exports = { ...api }; }",
    "function add(module) { module.exports.name = value; }",
    "function copy(exports) { Object.assign(exports, api); }",
    "function copy(module) { Object.assign(module.exports, api); }",
    "function copy(Object) { Object.assign(exports, api); }",
    'function copy(Reflect) { Reflect["set"](module.exports, "name", value); }',
    'import module from "./local.js"; module.exports = api;',
    'import exports from "./local.js"; Object.defineProperty(exports, "name", {});',
  ]) {
    assert.equal(lintFixture(source).length, 0, source);
  }
});

void test("shadowing is scoped to the local binding, leaving global CommonJS writes enforced", () => {
  for (const source of [
    "function fill(exports) { exports.name = 1; } exports.name = 2;",
    "function fill(module) { module.exports = api; } module.exports = api;",
    "function fill(Object) { Object.assign(exports, api); } Object.assign(exports, api);",
    'function fill(Reflect) { Reflect.set(exports, "name", 1); } Reflect.set(exports, "name", 2);',
  ]) {
    const findings = lintFixture(source, "source.cjs");
    assert.equal(findings.length, 1, source);
    assert.equal(findings[0].rule, "modularity(no-uncountable-exports)");
  }
});

void test("type-only declarations do not hide CommonJS assignments or mutation helpers", () => {
  for (const declaration of [
    "type module = {}; type exports = {}; type Object = {}; type Reflect = {};",
    "interface module {} interface exports {} interface Object {} interface Reflect {}",
    'import type { module, exports, Object, Reflect } from "./types.js";',
  ]) {
    for (const assignment of [
      "module.exports = api;",
      "exports.name = 1;",
      "Object.assign(module.exports, api);",
      'Reflect["defineProperty"](exports, "name", {});',
    ]) {
      const source = `${declaration} ${assignment}`;
      const findings = lintFixture(source, "source.cts");
      assert.equal(findings.length, 1, source);
      assert.equal(findings[0].rule, "modularity(no-uncountable-exports)");
    }
  }
});

void test("CommonJS casts retain the target binding for assignments and mutation helpers", () => {
  for (const source of [
    "(module as any).exports = api;",
    'module["exports" as const].name = 1;',
    '(Object as any)["assign"]((module.exports as any), api);',
    "Object.assign((exports as any), api);",
  ]) {
    assert.equal(lintFixture(source).length, 1, source);
    assert.equal(lintFixture(`function local(module, exports, Object) { ${source} }`).length, 0);
  }
});

void test("actual uncountable CommonJS exports cannot be grandfathered by a baseline", () => {
  for (const source of [
    "exports.name = 1;",
    "module.exports.name = 1;",
    "module.exports = api;",
    "module.exports = { ...api };",
    "Object.assign(module.exports, api);",
    "export = api;",
    "export = { ...api };",
  ]) {
    const findings = lintFixture(source, "source.cts");
    assert.equal(findings.length, 1, source);
    assert.throws(() => createBaseline(findings), /uncountable module syntax/u, source);

    const [finding] = findings;
    const identity = JSON.stringify([finding.file, finding.rule, finding.message]);
    const editedBaseline = { version: 1, entries: { [identity]: [100] } };
    assert.deepEqual(findRegressions(findings, editedBaseline), [{ ...finding, allowed: 0 }]);
  }
});

void test("actual CommonJS object budgets remain countable and grow with their surface", () => {
  const before = lintFixture("module.exports = { a, b, c, d, e, f };", "source.cjs");
  const after = lintFixture("module.exports = { a, b, c, d, e, f, g };", "source.cjs");
  const baseline = createBaseline(before);
  assert.equal(before.length, 6);
  assert.equal(after.length, 7);
  assert.equal(findRegressions(before, baseline).length, 0);
  assert.equal(findRegressions(after, baseline).length, 1);
});
