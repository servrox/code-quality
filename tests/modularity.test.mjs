import assert from "node:assert/strict";
import test from "node:test";

import { lintFixture } from "./helpers.mjs";

/** @param {number} count - Input to validate or compare. */
const declarations = (count) =>
  Array.from({ length: count }, (_, i) => `function f${i}() { return ${i}; }`).join("\n");
/** @param {number} count - Input to validate or compare. */
const exports = (count) =>
  Array.from({ length: count }, (_, i) => `export const v${i} = ${i};`).join("\n");
/** @param {string} source - Source to lint. @param {string} filename - Parser selection. */
const functionFindings = (source, filename = "example.ts") =>
  lintFixture(source, filename).filter(
    ({ message }) => message === "Maximum 8 top-level functions per file."
  );

void test("eight top-level functions pass; a ninth and tenth each add a finding", () => {
  assert.equal(lintFixture(declarations(8)).length, 0);
  assert.equal(lintFixture(declarations(9)).length, 1);
  assert.equal(lintFixture(declarations(10)).length, 2);
});

void test("callbacks do not spend the module function budget; direct arrows do", () => {
  assert.equal(lintFixture(`${declarations(8)}\n[1].map((x) => x + 1);`).length, 0);
  assert.equal(lintFixture(`${declarations(8)}\nconst ninth = () => 9;`).length, 1);
});

void test("exported arrows spend the function budget independently of the export budget", () => {
  for (const filename of ["example.mjs", "example.ts"]) {
    for (const [count, expected] of [
      [8, 0],
      [9, 1],
      [10, 2],
    ]) {
      const source = Array.from(
        { length: count },
        (_, i) => `export const f${i} = () => ${i};`
      ).join("\n");
      assert.equal(functionFindings(source, filename).length, expected, `${filename}: ${count}`);
    }
  }
});

void test("exported JSX arrows retain the eight-function boundary and monotonic findings", () => {
  for (const [count, expected] of [
    [8, 0],
    [9, 1],
    [10, 2],
  ]) {
    const source = Array.from(
      { length: count },
      (_, i) => `export const View${i} = () => <span>${i}</span>;`
    ).join("\n");
    assert.equal(functionFindings(source, "example.tsx").length, expected, `${count} JSX arrows`);
  }
});

void test("exported function expressions and single TypeScript wrappers consume one slot", () => {
  for (const binding of [
    "() => 9",
    "function () { return 9; }",
    "(() => 9) as () => number",
    "(() => 9) satisfies () => number",
    "(() => 9)!",
    "(function () { return 9; }) as () => number",
    "(function () { return 9; }) satisfies () => number",
    "(function () { return 9; })!",
  ]) {
    const exported = `export const extra = ${binding};`;
    assert.equal(functionFindings(`${declarations(7)}\n${exported}`).length, 0, binding);
    assert.equal(functionFindings(`${declarations(8)}\n${exported}`).length, 1, binding);
  }
});

void test("mixed private and exported functions count at every module position", () => {
  const ordinary = declarations(8).split("\n");
  for (const position of [0, 4, 8]) {
    const source = ordinary.toSpliced(position, 0, "export const extra = () => 9;").join("\n");
    assert.equal(functionFindings(source).length, 1, `position ${position}`);
    assert.equal(functionFindings(`${source}\nexport const tenth = () => 10;`).length, 2);
  }
});

void test("nested callbacks and methods in exported values do not spend module slots", () => {
  for (const exported of [
    "export const mapped = [1].map((value) => value + 1);",
    "export const object = { arrow: () => 1, method() { return 1; } };",
    "export const factory = create(() => () => 1);",
  ]) {
    assert.equal(functionFindings(`${declarations(8)}\n${exported}`).length, 0, exported);
  }
  const outer = `export const outer = () => {\n${declarations(20)}\nreturn () => 1;\n};`;
  assert.equal(functionFindings(`${declarations(7)}\n${outer}`).length, 0);
  assert.equal(functionFindings(`${declarations(8)}\n${outer}`).length, 1);
});

void test("grouped exported function bindings keep monotonic markers without nested matches", () => {
  for (const [source, expected] of [
    ["export const a = () => 1, b = () => 2;", 2],
    ["export const a = () => 1, b = () => 2, c = () => 3;", 3],
    ["export const a = [1].map(() => 1), b = { callback: () => 2 };", 0],
    ["export const outer = () => { const a = () => 1, b = () => 2; return a() + b(); };", 0],
  ]) {
    const findings = lintFixture(source).filter(
      ({ message }) => message === "Declare module-level function bindings separately."
    );
    assert.equal(findings.length, expected, source);
  }
});

void test("five ESM exports pass; sixth fails, including type/default exports", () => {
  assert.equal(lintFixture(exports(5)).length, 0);
  assert.equal(lintFixture(exports(6)).length, 1);
  assert.equal(lintFixture(`${exports(5)}\nexport type Extra = string;`).length, 1);
  assert.equal(lintFixture(`${exports(5)}\nexport default 6;`).length, 1);
});

void test("grouped, destructured and wildcard exports cannot bypass the budget", () => {
  for (const source of [
    "const a = 1, b = 2; export { a, b };",
    "export const { a, b } = { a: 1, b: 2 };",
    'export * from "./other.js";',
  ]) {
    assert.ok(lintFixture(source).length > 0, source);
  }
});

void test("physical line limits include comments and blank lines", () => {
  assert.equal(lintFixture("// comment\n".repeat(300)).length, 0);
  assert.equal(lintFixture("// comment\n".repeat(301)).length, 1);
  assert.equal(lintFixture("// comment\n".repeat(500), "example.test.ts").length, 0);
  assert.equal(lintFixture("// comment\n".repeat(501), "example.test.ts").length, 1);
});

void test("TypeScript wrappers and default functions still spend the function budget", () => {
  for (const ninth of [
    "const ninth = (() => 9) as () => number;",
    "const ninth = (() => 9) satisfies () => number;",
    "export default (() => 9) satisfies () => number;",
  ]) {
    assert.equal(lintFixture(`${declarations(8)}\n${ninth}`).length, 1);
  }
});

void test("adding bindings to an existing grouped or destructured export adds findings", () => {
  assert.equal(lintFixture("const a=1,b=2; export {a,b};").length, 2);
  assert.equal(lintFixture("const a=1,b=2,c=3; export {a,b,c};").length, 3);
  assert.equal(lintFixture("export const {a,b} = source;").length, 2);
  assert.equal(lintFixture("export const {a,b,c} = source;").length, 3);
  assert.equal(lintFixture("export const [a,b,c] = source;").length, 3);
});

void test("CommonJS literal exports enforce five keys with monotonic findings", () => {
  assert.equal(lintFixture("module.exports = {a,b,c,d,e};", "example.cjs").length, 0);
  assert.equal(lintFixture("module.exports = {a,b,c,d,e,f};", "example.cjs").length, 6);
  assert.equal(lintFixture("module['exports'] = {a,b,c,d,e,f,g};", "example.cjs").length, 7);
});

void test("uncountable CommonJS exports are marked; inline functions pass", () => {
  for (const source of [
    "exports.a = 1;",
    "module.exports.a = 1;",
    "module.exports = api;",
    "module.exports = {...api};",
    "Object.assign(module.exports, api);",
  ]) {
    assert.ok(lintFixture(source, "example.cjs").length > 0, source);
  }
  assert.equal(lintFixture("module.exports = () => 1;", "example.cjs").length, 0);
  assert.equal(
    lintFixture(`${declarations(8)}\nmodule.exports = () => 1;`, "example.cjs").length,
    1
  );
});

void test("literal computed mutation helpers cannot bypass CommonJS export checks", () => {
  for (const source of [
    'Object["assign"](module.exports, {a,b,c,d,e,f});',
    'Object["defineProperty"](exports, "sixth", {value: 6});',
    'Object["defineProperties"](module["exports"], {sixth: {value: 6}});',
    'Reflect["set"](exports, "sixth", 6);',
    'Reflect["defineProperty"](module.exports, "sixth", {value: 6});',
  ]) {
    assert.equal(lintFixture(source, "example.cjs").length, 1, source);
  }

  assert.equal(lintFixture('Object["keys"](module.exports);', "example.cjs").length, 0);
  assert.equal(lintFixture("Object[assign](module.exports, api);", "example.cjs").length, 0);
});

void test("TypeScript CommonJS exports share the object and function budgets", () => {
  assert.equal(lintFixture("export = {a,b,c,d,e};", "example.cts").length, 0);
  assert.equal(lintFixture("export = {a,b,c,d,e,f};", "example.cts").length, 6);
  assert.equal(lintFixture("export = {a,b,c,d,e,f,g};", "example.cts").length, 7);
  assert.equal(lintFixture("export = () => 1;", "example.cts").length, 0);
  assert.equal(lintFixture(`${declarations(8)}\nexport = () => 9;`, "example.cts").length, 1);

  for (const source of ["export = api;", "export = {...api};"]) {
    assert.ok(lintFixture(source, "example.cts").length > 0, source);
  }
});

void test(
  "nested functions and large ordinary objects do not trigger sibling backtracking",
  { timeout: 10_000 },
  () => {
    const source = `function outer() {\n${declarations(150)}\n}\nconst data = {${Array.from({ length: 150 }, (_, i) => `p${i}: ${i}`).join(",")}};`;
    assert.equal(lintFixture(source).length, 0);
  }
);

void test("modularity rejects ESM re-exports and imported bindings", () => {
  for (const source of [
    'export { value } from "./value.js";',
    'export * from "./value.js";',
    'export * as values from "./value.js";',
    'export type { Value } from "./value.js";',
    'import { value as local } from "./value.js"; export { local as value };',
    'import type { Value } from "./value.js"; export type { Value };',
    'import value from "./value.js"; export default value;',
    'import { value } from "./value.js"; export const alias = value;',
  ]) {
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("modularity allows local declarations in an index and rejects direct CJS forwarding", () => {
  assert.equal(lintFixture("const value = 1; export { value };", "index.ts").length, 0);
  assert.ok(lintFixture('module.exports = require("./value.cjs");', "index.cjs").length > 0);
});

void test("modularity distinguishes local bindings from imports with the same name", () => {
  for (const source of [
    'import { value } from "./value.js"; export namespace N { const value = 1; export const local = value; }',
    'import Value from "./value.js"; type Value = string; export type { Value };',
  ]) {
    assert.equal(lintFixture(source).length, 0, source);
  }
});

void test("modularity reports directly forwarded TypeScript and CommonJS bindings", () => {
  const scenarios = [
    ['import { value } from "./value.js"; export default value as number;', "source.ts"],
    ['import value from "./value.js"; export default value!;', "source.ts"],
    ['import value = require("./value.cjs"); export { value };', "source.ts"],
    ['export import value = require("./value.cjs");', "source.ts"],
    ['import * as values from "./value.js"; export const forwarded = values.value;', "source.ts"],
    ['const { value } = require("./value.cjs"); module.exports = { value };', "source.cjs"],
    ['module.exports = { value: require("./value.cjs").value };', "source.cjs"],
  ];

  for (const [source, filename] of scenarios) {
    assert.ok(
      lintFixture(source, filename).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }

  assert.equal(lintFixture("const value = 1; module.exports = { value };", "source.cjs").length, 0);
});

void test("modularity allows exports properties on locally bound module objects", () => {
  for (const source of [
    'function fill(module) { module.exports = { value: require("./value.cjs") }; }',
    'const module = {}; module["exports"] = { value: require("./value.cjs") };',
    'import module from "./local.js"; module.exports = { value: require("./value.cjs") };',
  ]) {
    assert.equal(lintFixture(source).length, 0, source);
  }

  assert.equal(
    lintFixture('const require = (name) => name; module.exports = { value: require("local") };')
      .length,
    0
  );
});

void test("modularity distinguishes local TypeScript aliases from imported namespace members", () => {
  for (const source of [
    "namespace Local { export const value = 1; } import alias = Local.value; export { alias };",
    "namespace Local { export const value = 1; } import alias = Local; export { alias };",
    "namespace Local { export const value = 1; } export import alias = Local.value;",
    "import First = Second; import Second = First; export { First };",
  ]) {
    assert.equal(lintFixture(source).length, 0, source);
  }

  for (const source of [
    'import * as Owner from "./value.js"; import alias = Owner.value; export { alias };',
    'import * as Owner from "./value.js"; export import alias = Owner.value;',
    'import * as Owner from "./value.js"; import Alias = Owner; import value = Alias.value; export { value };',
  ]) {
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("modularity rejects forwarded properties in TypeScript CommonJS export objects", () => {
  for (const source of [
    'import value = require("./value.cjs"); export = { value };',
    'const { value } = require("./value.cjs"); export = { value };',
    'export = { value: require("./value.cjs").value };',
  ]) {
    assert.ok(
      lintFixture(source, "source.cts").some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }

  assert.equal(lintFixture("const value = 1; export = { value };", "source.cts").length, 0);
});

void test("modularity unwraps TypeScript expressions in required bindings", () => {
  for (const expression of [
    'require("./value.cjs") as unknown',
    'require("./value.cjs") satisfies unknown',
    'require("./value.cjs")!',
    '(require("./value.cjs") as { value: number }).value',
    '((require("./value.cjs") as { value: number })!).value',
  ]) {
    const source = `const value = ${expression}; module.exports = { value };`;
    assert.ok(
      lintFixture(source, "source.cts").some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("modularity recognizes optional access to imported namespace members", () => {
  for (const source of [
    'import * as values from "./value.js"; export const value = values?.value;',
    'import * as values from "./value.js"; export default values?.value;',
    'const values = require("./value.cjs")?.values; module.exports = { values };',
  ]) {
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("modularity recognizes static template specifiers in require calls", () => {
  for (const source of [
    "module.exports = { value: require(`./value.cjs`).value };",
    "const value = require(`./value.cjs`).value; export { value };",
  ]) {
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("type-only declarations do not shadow CommonJS runtime globals", () => {
  for (const filename of ["source.ts", "source.cts"]) {
    for (const source of [
      'type module = {}; module.exports = { value: require("./value.cjs") };',
      'interface module {} module.exports = { value: require("./value.cjs") };',
      'type require = {}; const value = require("./value.cjs"); module.exports = { value };',
      'interface require {} const value = require("./value.cjs"); module.exports = { value };',
    ]) {
      assert.ok(
        lintFixture(source, filename).some(({ rule }) => rule === "modularity(no-reexports)"),
        `${filename}: ${source}`
      );
    }
  }
});

void test("modularity unwraps loader callees without mistaking loader members for imports", () => {
  for (const expression of [
    '(require as (name: string) => unknown)("./value.cjs")',
    '(require satisfies (name: string) => unknown)("./value.cjs")',
    'require!("./value.cjs")',
  ]) {
    const source = `const value = ${expression}; module.exports = { value };`;
    assert.ok(
      lintFixture(source, "source.cts").some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }

  for (const source of [
    'const value = require.resolve("./value.cjs"); module.exports = { value };',
    'const value = (require.resolve!)("./value.cjs"); module.exports = { value };',
    'const require = (name: string) => name; const value = require!("local"); module.exports = { value };',
  ]) {
    assert.equal(lintFixture(source, "source.cts").length, 0, source);
  }
});

void test("type-only imports leave runtime CommonJS globals visible", () => {
  for (const declaration of [
    'import type { module } from "./types.js";',
    'import { type module } from "./types.js";',
    'import type module from "./types.js";',
    'import type module = require("./types.cjs");',
    'import type { require } from "./types.js";',
    'import { type require } from "./types.js";',
  ]) {
    const source = `${declaration} module.exports = { value: require("./value.cjs") };`;
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("modularity unwraps static CommonJS module specifiers", () => {
  for (const specifier of [
    '"./value.cjs" as const',
    '"./value.cjs" satisfies string',
    '"./value.cjs"!',
    "`./value.cjs` as const",
  ]) {
    const source = `const value = require(${specifier}); export { value };`;
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }
});

void test("modularity unwraps CommonJS export targets while preserving their ownership", () => {
  for (const target of [
    "(module as any).exports",
    "module!.exports",
    '(module as any)["exports"]',
    'module["exports" as const]',
    "(module.exports as Record<string, unknown>)",
  ]) {
    const source = `import value from "./value.cjs"; ${target} = { value };`;
    assert.ok(
      lintFixture(source).some(({ rule }) => rule === "modularity(no-reexports)"),
      source
    );
  }

  for (const source of [
    'function fill(module) { (module as any).exports = { value: require("./value.cjs") }; }',
    'import value from "./value.cjs"; (container.module as any).exports = { value };',
  ]) {
    assert.equal(lintFixture(source).length, 0, source);
  }
});
