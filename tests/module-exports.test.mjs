import assert from "node:assert/strict";
import test from "node:test";

import { lintFixture } from "./helpers.mjs";

const interfaceRules = new Set([
  "modularity(no-pass-through-exports)",
  "modularity(no-boolean-selector)",
  "modularity(max-public-methods)",
]);

const members = "a() {} b() {} c() {} d() {} e() {} f() {}";
const namespaceMembers = `
  export const save = (value) => persist(value);
  export const select = (draft: boolean) => draft ? preview() : commit();
  export class Api { ${members} }
`;

/** @param {string} source - Export syntax under test. */
const findings = (source) => lintFixture(source).filter(({ rule }) => interfaceRules.has(rule));

void test("runtime exports remain visible beside same-named TypeScript types", () => {
  for (const [source, expected] of [
    [
      "import { persist } from './storage'; type Save = {}; const Save = (x) => persist(x); export { Save };",
      "no-pass-through-exports",
    ],
    [
      "import { persist } from './storage'; interface Save {} const Save = (x) => persist(x); export default Save;",
      "no-pass-through-exports",
    ],
    [
      "type Save = {}; const Save = (draft: boolean) => draft ? preview() : commit(); export { Save };",
      "no-boolean-selector",
    ],
    [
      `interface Api { extra: number } class Api { ${members} } export { Api };`,
      "max-public-methods",
    ],
    [
      `interface Api { extra: number } class Api { ${members} } export default Api;`,
      "max-public-methods",
    ],
  ]) {
    assert.ok(
      findings(source).some(({ rule }) => rule === `modularity(${expected})`),
      source
    );
  }
});

void test("function overload signatures do not hide the exported implementation", () => {
  for (const exportStatement of ["export { save };", "export default save;"]) {
    const source = `import { persist } from './storage';
      function save(value: string): string;
      function save(value: number): number;
      function save(value: string | number) { return persist(value); }
      ${exportStatement}`;
    assert.equal(findings(source).length, 1, source);
  }
});

void test("namespace-private exports do not become module-public implementations", () => {
  for (const source of [
    `import { persist } from './storage'; namespace Internal { ${namespaceMembers} } export const version = 1;`,
    `import { persist } from './storage'; export namespace Public { namespace Internal { ${namespaceMembers} } export const version = 1; }`,
  ]) {
    assert.equal(findings(source).length, 0, source);
  }
});

void test("explicitly public namespaces retain all three interface checks", () => {
  for (const source of [
    `import { persist } from './storage'; export namespace Public { ${namespaceMembers} }`,
    `import { persist } from './storage'; namespace Public { ${namespaceMembers} } export { Public };`,
    `import { persist } from './storage'; namespace Public { ${namespaceMembers} } export default Public;`,
    `import { persist } from './storage'; export namespace Public { export namespace Nested { ${namespaceMembers} } }`,
  ]) {
    const actual = findings(source);
    assert.equal(actual.length, 3, source);
    assert.deepEqual(new Set(actual.map(({ rule }) => rule)), interfaceRules);
  }
});

void test("merged namespaces retain each public implementation through local exports", () => {
  for (const exported of [
    "export { Public };",
    "export default Public;",
    "const alias = Public; export { alias };",
  ]) {
    const source = `import { persist } from './storage';
      namespace Public { export const save = (x) => persist(x); }
      namespace Public {
        export const select = (draft: boolean) => draft ? preview() : commit();
        export class Api { ${members} }
        namespace Internal { ${namespaceMembers} }
      }
      ${exported}`;
    const actual = findings(source);
    assert.equal(actual.length, 3, source);
    assert.deepEqual(new Set(actual.map(({ rule }) => rule)), interfaceRules);
  }
});

void test("namespace merges do not hide callable and class implementations", () => {
  for (const [declaration, expected] of [
    ["function Api(x) { return persist(x); }", "no-pass-through-exports"],
    [
      "function Api(draft: boolean) { return draft ? preview() : commit(); }",
      "no-boolean-selector",
    ],
    [`class Api { ${members} }`, "max-public-methods"],
  ]) {
    const source = `import { persist } from './storage'; ${declaration}
      namespace Api { export const version = 1; }
      export { Api }; export default Api;`;
    const actual = findings(source);
    assert.equal(actual.length, 1, source);
    assert.equal(actual[0].rule, `modularity(${expected})`);
  }
});

void test("direct destructured exports do not expose unrelated initializer properties", () => {
  const object = `{
    version: 1,
    privateSave: (x) => persist(x),
    privateSelector: (draft: boolean) => draft ? preview() : commit(),
    privateApi: { ${members.replaceAll("} ", "}, ")} }
  }`;
  for (const declaration of [
    `export const { version } = ${object};`,
    `export const [version] = [1, ${object}];`,
  ]) {
    assert.equal(
      findings(`import { persist } from './storage'; ${declaration}`).length,
      0,
      declaration
    );
  }
});

void test("destructured local fallbacks are not classified as imported implementations", () => {
  for (const binding of [
    "const { persist: chosen = local } = storage;",
    "const [chosen = local] = storage;",
    "const { outer: { persist: chosen } = { persist: local } } = storage;",
  ]) {
    for (const exported of ["export { chosen };", "export const save = (x) => chosen(x);"]) {
      const source = `import * as storage from './storage'; function local(x) { validate(x); return x; } ${binding} ${exported}`;
      const result = lintFixture(source).filter(({ rule }) =>
        ["modularity(no-pass-through-exports)", "modularity(no-reexports)"].includes(rule)
      );
      assert.equal(result.length, 0, source);
    }
  }
});

void test("ordinary imported-member destructuring remains enforced", () => {
  for (const binding of ["const { persist: chosen } = storage;", "const [chosen] = storage;"]) {
    const source = `import * as storage from './storage'; ${binding} export const save = (x) => chosen(x);`;
    assert.equal(findings(source).length, 1, source);
  }
});
