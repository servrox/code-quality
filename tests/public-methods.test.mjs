import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { createBaseline, findRegressions, normalizeLint } from "../src/baseline.mjs";
import { lintFixture } from "./helpers.mjs";

const oxlint = fileURLToPath(new URL("bin/oxlint", import.meta.resolve("oxlint/package.json")));
const rule = new URL("../oxlint/public-methods.mjs", import.meta.url).href;
const reportSchema = z.object({
  number_of_files: z.literal(1),
  diagnostics: z.array(
    z.object({
      code: z.literal("modularity(max-public-methods)"),
      message: z.string(),
      filename: z.string(),
      labels: z
        .array(
          z.object({
            span: z.object({ offset: z.number(), length: z.number(), line: z.number() }),
          })
        )
        .min(1),
    })
  ),
});

// The shared lintFixture loads presets only; this plugin isolates configurable budgets and diagnostics.
/** @param {string} source - Fixture source. @param {object} options - Rule options. @param {string} filename - Parser and scope selection. */
const runFixture = (source, options = {}, filename = "example.ts") => {
  const directory = mkdtempSync(path.join(tmpdir(), "public-methods-"));

  try {
    const target = path.join(directory, filename);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, source);
    writeFileSync(
      path.join(directory, "plugin.mjs"),
      `import rule from ${JSON.stringify(rule)};\n` +
        'export default { rules: { "max-public-methods": rule } };\n'
    );
    const config = {
      categories: { correctness: "off" },
      jsPlugins: [{ name: "modularity", specifier: path.join(directory, "plugin.mjs") }],
      rules: { "modularity/max-public-methods": ["error", options] },
    };
    writeFileSync(
      path.join(directory, "oxlint.config.mjs"),
      `export default ${JSON.stringify(config)};\n`
    );
    const result = spawnSync(
      process.execPath,
      [oxlint, "--config", "oxlint.config.mjs", "--format=json", filename],
      { cwd: directory, encoding: "utf-8", maxBuffer: 10 * 1024 * 1024, timeout: 15_000 }
    );
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);

    return result;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

/** @param {string} source - Fixture source. @param {object} options - Rule options. @param {string} filename - Parser and scope selection. */
const lintPublic = (source, options = {}, filename = "example.ts") => {
  const result = runFixture(source, options, filename);
  assert.ok(result.status === 0 || result.status === 1, result.stderr || result.stdout);
  assert.match(result.stdout, /^\s*\{/u, result.stderr || result.stdout);

  return reportSchema.parse(JSON.parse(result.stdout));
};

/** @param {number} count - Number of distinct callable keys. @param {string} separator - Class or object separator. */
const methods = (count, separator = "\n") =>
  Array.from({ length: count }, (_, index) => `m${index}() {}`).join(separator);

void test("the shared modularity preset enables the default public method budget", () => {
  assert.equal(lintFixture(`export class Api { ${methods(5)} }`).length, 0);
  const findings = lintFixture(`export class Api { ${methods(7)} }`);
  assert.equal(findings.length, 2);
  assert.ok(findings.every(({ rule: name }) => name === "modularity(max-public-methods)"));
});

void test("exported classes allow five methods and report the sixth and seventh individually", () => {
  for (const [count, expected] of [
    [5, 0],
    [6, 1],
    [7, 2],
  ]) {
    const source = `export class Api {\n${methods(count)}\n}`;
    const report = lintPublic(source);
    assert.equal(report.diagnostics.length, expected, `${count} methods`);
    assert.deepEqual(
      report.diagnostics.map(({ labels }) => labels[0].span.line),
      [7, 8].slice(0, expected)
    );
    for (const { labels } of report.diagnostics) {
      const { offset, length } = labels[0].span;
      assert.match(source.slice(offset, offset + length), /^m[56]$/u);
    }
  }
});

void test("exported object literals have the same five-six-seven boundary", () => {
  for (const filename of ["example.mjs", "example.ts"]) {
    for (const [count, expected] of [
      [5, 0],
      [6, 1],
      [7, 2],
    ]) {
      const report = lintPublic(`export const api = { ${methods(count, ",\n")} };`, {}, filename);
      assert.equal(report.diagnostics.length, expected, `${filename}: ${count}`);
    }
  }
});

void test("each exported container gets its own configurable positive method budget", () => {
  assert.equal(lintPublic(`export class Api { ${methods(2)} }`, { max: 2 }).diagnostics.length, 0);
  const limited = lintPublic(`export class Api { ${methods(4)} }`, { max: 2 });
  assert.equal(limited.diagnostics.length, 2);
  assert.match(limited.diagnostics[0].message, /Maximum 2 public methods/u);
  const source = `export class First { ${methods(5)} }\nexport const second = { ${methods(5, ",")} };`;
  assert.equal(lintPublic(source).diagnostics.length, 0);
});

void test("invalid method budgets are rejected by the rule schema", () => {
  for (const options of [{ max: 0 }, { max: -1 }, { max: 1.5 }, { max: "5" }, { extra: 1 }]) {
    const result = runFixture("export class Api {}", options);
    assert.notEqual(result.status, 0, JSON.stringify(options));
    assert.match(`${result.stderr}${result.stdout}`, /max-public-methods/u);
  }
});

void test("stable per-key findings expose growth beyond an accepted baseline", () => {
  const six = normalizeLint(lintPublic(`export class Api { ${methods(6)} }`));
  const seven = normalizeLint(lintPublic(`export class Api { ${methods(7)} }`));
  assert.equal(six.length, 1);
  assert.equal(seven.length, 2);
  assert.equal(seven[0].message, six[0].message);
  assert.equal(seven[1].message, six[0].message);
  assert.match(six[0].message, /split|extract|separate/iu);
  assert.equal(findRegressions(seven, createBaseline(six)).length, 1);
});

void test("constructors, private methods, protected methods, and static blocks spend no slots", () => {
  const ignored = `
    constructor() {}
    private hidden() {}
    protected inherited() {}
    #secret() {}
    private arrow = () => {};
    protected callback = function () {};
    static #staticSecret() {}
    private get state() { return 0; }
    protected set state(value: number) {}
    static { const internal = () => {}; internal(); }
  `;
  assert.equal(lintPublic(`export class Api { ${ignored} ${methods(5)} }`).diagnostics.length, 0);
  assert.equal(lintPublic(`export class Api { ${ignored} ${methods(6)} }`).diagnostics.length, 1);
});

void test("public methods and function or arrow fields share the class budget", () => {
  const source = `export class Api {
    public first() {}
    async second() {}
    *third() {}
    readonly fourth = () => {};
    fifth = function () {};
    public sixth = async () => {};
  }`;
  const report = lintPublic(source);
  assert.equal(report.diagnostics.length, 1);
  const { offset, length } = report.diagnostics[0].labels[0].span;
  assert.equal(source.slice(offset, offset + length), "sixth");
});

void test("object methods, function properties, arrows, and accessors are callable operations", () => {
  const source = `export const api = {
    first() {}, async second() {}, *third() {},
    fourth: function () {}, fifth: () => {},
    get sixth() { return 1; }, set seventh(value) {}
  };`;
  assert.equal(lintPublic(source).diagnostics.length, 2);
});

void test("data-only DTOs do not consume public method slots", () => {
  const data = `name: "api", count: 1, ready: true, nullable: null, list: [],
    options: {}, nested: { value: 1, label: "nested" }`;
  assert.equal(lintPublic(`export const dto = { ${data} };`).diagnostics.length, 0);
  const fields = "name = 'api'; count = 1; ready = true; nullable = null; list = []; options = {};";
  assert.equal(lintPublic(`export class Dto { ${fields} }`).diagnostics.length, 0);
});

void test("nested public containers receive independent budgets and private class fields do not", () => {
  const source = `export const api = {
    nested: { ${methods(6, ",")} }, type: class { ${methods(7)} }
  };
  export class Parent {
    child = { ${methods(6, ",")} };
    private hidden = { ${methods(7, ",")} };
    protected internal = class { ${methods(7)} };
    #secret = { ${methods(7, ",")} };
  }`;
  assert.equal(lintPublic(source).diagnostics.length, 4);
});

void test("getters and setters on the same public key count only once", () => {
  const pair = "get state() { return 1; }\nset state(value) {}";
  assert.equal(lintPublic(`export class Api { ${methods(4)} ${pair} }`).diagnostics.length, 0);
  assert.equal(lintPublic(`export class Api { ${methods(5)} ${pair} }`).diagnostics.length, 1);
  const objectPair = "get state() { return 1; }, set state(value) {}";
  assert.equal(
    lintPublic(`export default { ${methods(4, ",")}, ${objectPair} };`).diagnostics.length,
    0
  );
  assert.equal(
    lintPublic(`export default { ${methods(5, ",")}, ${objectPair} };`).diagnostics.length,
    1
  );
});

void test("static and instance keys count separately while accessor pairs stay deduplicated", () => {
  const source = `export class Api {
    get state() { return 1; } set state(value) {}
    static get state() { return 1; } static set state(value) {}
  }`;
  assert.equal(lintPublic(source, { max: 1 }).diagnostics.length, 1);
  const sharedNames = `export class Api {
    first() {} second() {} third() {}
    static first() {} static second() {} static third() {}
  }`;
  assert.equal(lintPublic(sharedNames).diagnostics.length, 1);
});

void test("duplicate literal names and computed static keys consume only one slot per key", () => {
  const repeated = 'first() {}, "first"() {}, ["first"]() {}, [`first`]() {}, 1() {}, "1"() {}';
  assert.equal(lintPublic(`export const api = { ${repeated} };`, { max: 2 }).diagnostics.length, 0);
  const repeatedClass = 'first() {} "first"() {} ["first"]() {} [`first`]() {} 1() {} "1"() {}';
  assert.equal(
    lintPublic(`export class Api { ${repeatedClass} }`, { max: 2 }, "example.mjs").diagnostics
      .length,
    0
  );
  assert.equal(
    lintPublic('export default { ["a"]() {}, [`b`]() {}, [3]() {} };', { max: 2 }).diagnostics
      .length,
    1
  );
});

void test("repeating an excess key does not add a duplicate diagnostic", () => {
  const source = `export const api = { ${methods(6, ",")}, m5() {}, ["m5"]() {}, m6() {} };`;
  assert.equal(lintPublic(source).diagnostics.length, 2);
});

void test("public auto-accessors count as one interface operation each", () => {
  const source = `export class Api {
    ${methods(5)}
    accessor state = 1;
    private accessor hidden = 2;
    accessor #secret = 3;
  }`;
  assert.equal(lintPublic(source).diagnostics.length, 1);
});

void test("local export specifiers, immutable aliases, and default exports resolve containers", () => {
  for (const source of [
    `class Api { ${methods(6)} } export { Api };`,
    `const api = { ${methods(6, ",")} }; const alias = api; export { alias as publicApi };`,
    `const api = { ${methods(6, ",")} }; const alias = api; export default alias;`,
    `export default class { ${methods(6)} }`,
    `export const Api = class { ${methods(6)} };`,
    `export default { ${methods(6, ",")} };`,
  ]) {
    assert.equal(lintPublic(source).diagnostics.length, 1, source);
  }
});

void test("multiple exports of a local container never duplicate its excess keys", () => {
  const source = `export class Api { ${methods(7)} }
    const Alias = Api; export { Alias }; export default Api;`;
  assert.equal(lintPublic(source).diagnostics.length, 2);
});

void test("mutable aliases and destructured bindings do not expose an assumed container", () => {
  for (const source of [
    `let api = { ${methods(7, ",")} }; export { api };`,
    `const api = { ${methods(7, ",")} }; let alias = api; export default alias;`,
    `const { api } = { api: { ${methods(7, ",")} } }; export { api };`,
    `const [api] = [{ ${methods(7, ",")} }]; export default api;`,
  ]) {
    assert.equal(lintPublic(source).diagnostics.length, 0, source);
  }
});

void test("immutable local method aliases spend one slot per public key", () => {
  const bindings = "const localArrow = () => {}; const middle = localArrow; const alias = middle;";
  for (const [count, expected] of [
    [5, 0],
    [6, 1],
    [7, 2],
  ]) {
    const properties = Array.from({ length: count }, (_, index) => `m${index}: alias`).join(",");
    const fields = Array.from({ length: count }, (_, index) => `m${index} = alias;`).join("\n");
    const object = `${bindings} export const api = { ${properties} };`;
    const declaration = `${bindings} export class Api { ${fields} }`;
    assert.equal(lintPublic(object).diagnostics.length, expected, `object: ${count} aliases`);
    assert.equal(lintPublic(declaration).diagnostics.length, expected, `class: ${count} aliases`);
  }
});

void test("TypeScript-wrapped aliases of local functions remain callable", () => {
  for (const binding of [
    "const local = function () {};",
    "function local() {}",
    "const local = ((() => {}) as () => void)!;",
  ]) {
    const source = `${binding}
      const middle = (local as () => void)!;
      const alias = middle satisfies () => void;
      export const api = { first: alias, second: alias, third: alias,
        fourth: alias, fifth: alias, sixth: alias };`;
    assert.equal(lintPublic(source).diagnostics.length, 1, binding);
  }
});

void test("shorthand properties count immutable local callable aliases", () => {
  const source = `const first = () => {}; const second = first; const third = second;
    const fourth = third; const fifth = fourth; const sixth = fifth;
    export default { first, second, third, fourth, fifth, sixth };`;
  assert.equal(lintPublic(source).diagnostics.length, 1);
});

void test("reassigned function bindings do not establish callable properties", () => {
  const source = `function reassigned() {} reassigned = 1; const alias = reassigned;
    export const api = { unknown: alias, ${methods(5, ",")} };
    export class Api { unknown = alias; ${methods(5)} }`;
  assert.equal(lintPublic(source).diagnostics.length, 0);
});

void test("mutable, destructured, cyclic, imported, factory, and data aliases remain unknown", () => {
  const bindings = `import { external } from "./dependency.mjs";
    const local = () => {};
    let mutable = local; var variable = local;
    const mutableAlias = mutable;
    const { destructured } = { destructured: local };
    const [element] = [local];
    const cyclicA = cyclicB; const cyclicB = cyclicA;
    const data = { ready: true }; const literal = 1;
    const generated = makeApi(); const importedAlias = external;
    class Constructor {}`;
  const names = [
    "mutable",
    "variable",
    "mutableAlias",
    "destructured",
    "element",
    "cyclicA",
    "cyclicB",
    "data",
    "literal",
    "generated",
    "importedAlias",
    "Constructor",
  ];
  const fields = names.map((name) => `${name} = ${name};`).join("\n");
  const source = `${bindings}
    export const api = { ${names.join(",")}, ${methods(5, ",")} };
    export class Api { ${fields} ${methods(5)} }`;
  assert.equal(lintPublic(source).diagnostics.length, 0);
});

void test("CommonJS assignments and TypeScript export equals expose local containers", () => {
  for (const [source, filename] of [
    [`module.exports = { ${methods(6, ",")} };`, "example.cjs"],
    [`module["exports"] = class { ${methods(6)} };`, "example.cjs"],
    [`const api = { ${methods(6, ",")} }; module.exports = api;`, "example.cjs"],
    [`export = { ${methods(6, ",")} };`, "example.cts"],
    [`class Api { ${methods(6)} } const Alias = Api; export = Alias;`, "example.cts"],
  ]) {
    assert.equal(lintPublic(source, {}, filename).diagnostics.length, 1, source);
  }
});

void test("real TypeScript wrappers do not hide containers or callable properties", () => {
  for (const expression of [
    `({ ${methods(6, ",")} }) as Record<string, unknown>`,
    `({ ${methods(6, ",")} }) satisfies Record<string, unknown>`,
    `({ ${methods(6, ",")} })!`,
    `<Record<string, unknown>>({ ${methods(6, ",")} })`,
  ]) {
    assert.equal(lintPublic(`export default ${expression};`).diagnostics.length, 1, expression);
  }
  const wrapped = `export const api = {
    first: (() => {}) as () => void,
    second: (() => {}) satisfies () => void,
    third: (() => {})!,
    fourth: <() => void>(() => {}),
    fifth: ((function () {}) as () => void)!,
    sixth: (((() => {}) as () => void)!) satisfies () => void
  };`;
  assert.equal(lintPublic(wrapped).diagnostics.length, 1);
});

void test("type-only declarations and overload signatures do not add runtime methods", () => {
  const signatures = "a(): void; b(): void; c(): void; d(): void; e(): void; f(): void;";
  const source = `export interface Shape { ${signatures} }
    export type Contract = { ${signatures} };
    export declare class Ambient { ${signatures} }
    export abstract class Base {
      abstract a(): void; abstract b(): void; abstract c(): void;
      abstract d(): void; abstract e(): void; abstract f(): void;
    }
    class Internal { ${methods(6)} } export type { Internal };`;
  assert.equal(lintPublic(source).diagnostics.length, 0);
  const overloads = `export class Api {
    call(value: string): void;
    call(value: number): void;
    call(value: string | number) {}
    ${methods(4)}
  }`;
  assert.equal(lintPublic(overloads).diagnostics.length, 0);
});

void test("private containers and ordinary exported functions are outside the method budget", () => {
  const source = `class Internal { ${methods(7)} }
    const internal = { ${methods(7, ",")} };
    export function factory() { return { ${methods(7, ",")} }; }
    export const factoryArrow = () => class { ${methods(7)} };
    export const count = 42;`;
  assert.equal(lintPublic(source).diagnostics.length, 0);
});

void test("inherited, spread, factory-generated, and dynamic members are not inferred", () => {
  const source = `class Base { ${methods(7)} }
    export class Api extends Base { ${methods(5)} [getKey()]() {} }
    const extra = { ${methods(7, ",")} };
    export const api = { ...extra, ${methods(5, ",")}, [getKey()]() {} };
    api.later = () => {};
    export const generated = makeApi();`;
  assert.equal(lintPublic(source).diagnostics.length, 0);
});

void test("shadowed CommonJS bindings do not make private objects public", () => {
  const source = `function local(module) { module.exports = { ${methods(7, ",")} }; }
    local({});`;
  assert.equal(lintPublic(source, {}, "example.cjs").diagnostics.length, 0);
});

void test("test filenames and TSX syntax retain the configured rule behavior", () => {
  const source = `export const views = { ${methods(5, ",")}, sixth: () => <span /> };`;
  for (const filename of ["example.tsx", "example.test.tsx", "tests/example.spec.tsx"]) {
    assert.equal(lintPublic(source, {}, filename).diagnostics.length, 1, filename);
  }
});
