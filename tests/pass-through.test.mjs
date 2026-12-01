import assert from "node:assert/strict";
import test from "node:test";

import { createBaseline, findRegressions } from "../src/baseline.mjs";
import { lintFixture } from "./helpers.mjs";

const rule = "modularity(no-pass-through-exports)";
/** @param {string} source - Export under test. @param {string} filename - Parser selection. */
const findings = (source, filename = "example.ts") =>
  lintFixture(source, filename).filter((finding) => finding.rule === rule);

void test("exported forwarding functions cannot hide re-exports behind a call", () => {
  for (const declaration of [
    "export const save = (value) => persist(value);",
    "export function save(value) { return persist(value); }",
    "const save = (value) => persist(value); export { save };",
    "function save(value) { return persist(value); } export default save;",
    "const save = (value) => persist(value); const alias = save; export { alias };",
    "export default ((value) => persist(value)) satisfies Function;",
    "export const save = (...values) => persist(...values);",
    "export const save = () => persist();",
    "export default { save: (value) => persist(value) };",
  ]) {
    assert.equal(
      findings(`import { persist } from './storage'; ${declaration}`).length,
      1,
      declaration
    );
  }
});

void test("forwarding detection resolves namespace and CommonJS imports", () => {
  for (const [source, filename] of [
    [
      'import * as storage from "./storage"; export const save = (x) => storage.persist(x);',
      "a.ts",
    ],
    [
      'const { persist } = require("./storage"); module.exports = { save: (x) => persist(x) };',
      "a.cjs",
    ],
    ['import persist = require("./storage"); export = (x) => persist(x);', "a.cts"],
    ['const persist = require("./storage"); module.exports = (x) => persist(x);', "a.cjs"],
  ]) {
    assert.equal(findings(source, filename).length, 1, source);
  }
});

void test("adapters that change arguments, results, timing or behavior remain valid", () => {
  for (const declaration of [
    "export const save = (value) => persist(value.trim());",
    "export const save = (value) => persist(value, 'safe');",
    "export const save = (value = 1) => persist(value);",
    "export const save = ({ value }) => persist(value);",
    "export const save = (a, b) => persist(b, a);",
    "export const save = (value) => ({ result: persist(value) });",
    "export const save = async (value) => persist(value);",
    "export function* save(value) { return persist(value); }",
    "export function save(value) { validate(value); return persist(value); }",
    "export const save = (value) => persist?.(value);",
    "export default { get value() { return persist(); } };",
    "const save = (value) => persist(value); use(save);",
    "export const save = (persist) => persist(persist);",
    "function save(value) { return persist(value); } export type Signature = typeof save;",
  ]) {
    assert.equal(
      findings(`import { persist } from './storage'; ${declaration}`).length,
      0,
      declaration
    );
  }
});

for (const [method, parameters] of [
  ["bind", "receiver"],
  ["apply", "receiver, args"],
  ["call", "receiver, value"],
]) {
  void test(`${method} receiver and argument-list adapters are not identity forwarders`, () => {
    for (const callee of [
      `persist.${method}`,
      `persist["${method}"]`,
      `((persist as Function).${method} as Function)`,
      `((persist as Function)["${method}"]!)`,
      `(persist[("${method}" as const)] satisfies Function)`,
    ]) {
      const source = `import { persist } from "./storage";
        export const save = (${parameters}) => ${callee}(${parameters});`;
      assert.equal(findings(source).length, 0, callee);
    }
  });
}

void test("receiver adapters on namespace and CommonJS imports remain valid", () => {
  for (const [source, filename] of [
    [
      'import * as storage from "./storage"; export const save = (receiver, value) => storage.persist.call(receiver, value);',
      "example.ts",
    ],
    [
      'const persist = require("./storage"); module.exports = (receiver, args) => persist["apply"](receiver, args);',
      "example.cjs",
    ],
    [
      'import persist = require("./storage"); export = (receiver) => (persist.bind as Function)(receiver);',
      "example.cts",
    ],
  ]) {
    assert.equal(findings(source, filename).length, 0, source);
  }
});

void test("ordinary imported callables and intermediate members keep identity detection", () => {
  for (const name of ["bind", "apply", "call"]) {
    const direct = `import { ${name} } from "./storage";
      export const save = (value) => ${name}(value);`;
    const nested = `import * as storage from "./storage";
      export const save = (value) => storage.${name}.persist(value);`;
    assert.equal(findings(direct).length, 1, direct);
    assert.equal(findings(nested).length, 1, nested);
  }
});

void test("namespace exports named bind, apply or call remain ordinary forwarding targets", () => {
  for (const name of ["bind", "apply", "call"]) {
    for (const callee of [`storage.${name}`, `storage["${name}"]`, `alias.${name}`]) {
      const source = `import * as storage from "./storage"; const alias = storage;
        export const save = (value) => ${callee}(value);`;
      assert.equal(findings(source).length, 1, source);
    }
  }
});

void test("leading typed this parameters do not conceal runtime identity forwarding", () => {
  for (const declaration of [
    "export function save(this: void, value: string) { return persist(value); }",
    "export default function (this: unknown, value: string) { return persist(value); }",
    "export const save = function (this: void, value: string) { return persist(value); };",
    "export default { save(this: void, value: string) { return persist(value); } };",
    "export class Store { save(this: Store, value: string) { return persist(value); } }",
    "export function save(this: void) { return persist(); }",
    "export function save(this: void, ...values: string[]) { return persist(...values); }",
  ]) {
    const source = `import { persist } from "./storage"; ${declaration}`;
    assert.equal(findings(source).length, 1, declaration);
  }
});

void test("typed this retains argument, receiver, and asynchronous adaptations", () => {
  for (const declaration of [
    "export function save(this: void, value = 1) { return persist(value); }",
    "export function save(this: void, { value }: { value: string }) { return persist(value); }",
    "export function save(this: unknown, value: string) { return persist(this, value); }",
    "export function save(this: unknown, value: string) { return persist.call(this, value); }",
    "export function save(this: void, first: string, second: string) { return persist(second, first); }",
    "export function save(thisValue: unknown, value: string) { return persist(value); }",
    "export async function save(this: void, value: string) { return persist(value); }",
    "export function* save(this: void, value: string) { return persist(value); }",
  ]) {
    const source = `import { persist } from "./storage"; ${declaration}`;
    assert.equal(findings(source).length, 0, declaration);
  }
});

void test("forwarders to local implementation stay behind their public interface", () => {
  for (const source of [
    "function persist(value) { validate(value); return store(value); } export const save = (value) => persist(value);",
    "const require = (name) => name; const persist = require('./local'); export const save = (x) => persist(x);",
    "const first = second; const second = first; export { first };",
    'import { persist } from "./storage"; const module = {}; module.exports = { save: (x) => persist(x) };',
  ]) {
    assert.equal(findings(source).length, 0, source);
  }
});

void test("multiple exports of one forwarding function produce one finding", () => {
  const result = findings(
    "import { persist } from './storage'; const save = (x) => persist(x); export { save }; export default save;"
  );
  assert.equal(result.length, 1);
});

void test("immutable aliases cannot conceal an imported forwarding target", () => {
  for (const source of [
    "import { persist } from './storage'; const write = persist; export const save = (x) => write(x);",
    "import * as storage from './storage'; const write = storage.persist; const alias = write; export const save = (x) => alias(x);",
  ]) {
    assert.equal(findings(source).length, 1, source);
  }
});

void test("forwarding exports cannot be hidden by a migration baseline", () => {
  const result = findings(
    "import { persist } from './storage'; export const save = (x) => persist(x);"
  );
  assert.equal(result.length, 1);
  assert.throws(() => createBaseline(result), /before baselining/u);
  const [finding] = result;
  const key = JSON.stringify([finding.file, finding.rule, finding.message]);
  assert.equal(findRegressions(result, { version: 1, entries: { [key]: [100] } }).length, 1);
});
