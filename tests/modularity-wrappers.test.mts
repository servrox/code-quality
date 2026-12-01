import assert from "node:assert/strict";
import test from "node:test";

import { createBaseline, findRegressions } from "../src/baseline.mjs";
import { lintFixture } from "./helpers.mjs";

const wrappedObjects = (value: string) => [
  `(${value} as const)`,
  `(${value} satisfies Record<string, unknown>)`,
  `((${value} as const)!)`,
  `(<Record<string, unknown>>${value})`,
];

const wrappedFunctions = (value: string) => [
  `(${value} as () => number)`,
  `(${value} satisfies () => number)`,
  `((${value} as () => number)!)`,
  `(<() => number>${value})`,
];

const functions = (count: number) =>
  Array.from({ length: count }, (_, index) => `function local${index}() { return ${index}; }`).join(
    "\n"
  );

const functionCount = (source: string) =>
  lintFixture(source).filter(({ rule }) => rule === "modularity(max-top-level-functions)").length;

void test("transparent TypeScript wrappers preserve countable CommonJS objects and functions", () => {
  for (const expression of [...wrappedObjects("{ value: 1 }"), ...wrappedFunctions("(() => 1)")]) {
    for (const assignment of [`module.exports = ${expression};`, `export = ${expression};`]) {
      assert.deepEqual(lintFixture(assignment), [], assignment);
    }
  }
});

void test("wrapped CommonJS object budgets retain their count and baseline growth", () => {
  for (const expression of wrappedObjects("{ a, b, c, d, e, f }")) {
    const before = lintFixture(`module.exports = ${expression};`);
    const after = lintFixture(`module.exports = ${expression.replace("f }", "f, g }")};`);
    assert.equal(before.length, 6, expression);
    assert.ok(
      before.every(({ rule }) => rule === "modularity(max-exports)"),
      expression
    );
    assert.equal(after.length, 7, expression);
    assert.equal(findRegressions(after, createBaseline(before)).length, 1, expression);
  }
});

void test("wrappers cannot hide CommonJS spreads or indirect exports", () => {
  for (const expression of [
    ...wrappedObjects("{ ...api }"),
    "((api as Record<string, unknown>)!)",
    "(<Record<string, unknown>>api)",
  ]) {
    for (const assignment of [`module.exports = ${expression};`, `export = ${expression};`]) {
      const findings = lintFixture(assignment);
      assert.equal(findings.length, 1, assignment);
      assert.equal(findings[0].rule, "modularity(no-uncountable-exports)");
      assert.throws(() => createBaseline(findings), /uncountable module syntax/u);
    }
  }
});

void test("wrapped local, ESM and CommonJS functions each consume their runtime slot", () => {
  for (const expression of wrappedFunctions("(() => 9)")) {
    for (const declaration of [
      `const ninth = ${expression};`,
      `export const ninth = ${expression};`,
      `export default ${expression};`,
      `module.exports = ${expression};`,
      `export = ${expression};`,
    ]) {
      assert.equal(functionCount(`${functions(7)}\n${declaration}`), 0, declaration);
      assert.equal(functionCount(`${functions(8)}\n${declaration}`), 1, declaration);
    }
  }
});

void test("grouped wrapped function declarations cannot share a single budget slot", () => {
  const bindings = Array.from(
    { length: 10 },
    (_, index) => `local${index} = ((() => ${index}) as () => number)!`
  );
  const firstEight = `const ${bindings.slice(0, 8).join(", ")};`;
  const allTen = `const ${bindings.join(", ")};`;
  assert.equal(functionCount(firstEight), 0);
  assert.equal(functionCount(allTen), 2);
  assert.equal(functionCount(`export ${allTen}`), 2);
});

void test("wrapped function values preserve local CommonJS shadows and nested-function scope", () => {
  assert.equal(
    functionCount(
      `${functions(8)}\nconst module = {}; module.exports = ((() => 9) as () => number)!;`
    ),
    0
  );
  assert.equal(
    functionCount(`${functions(8)}\nconst value = { nested: ((() => 9) as () => number)! };`),
    0
  );
});
