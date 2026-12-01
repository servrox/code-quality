import assert from "node:assert/strict";
import test from "node:test";

import { lintFixture } from "./helpers.mjs";

const values = (count: number) =>
  Array.from({ length: count }, (_, index) => `export const value${index} = ${index};`).join("\n");

const functions = (count: number) =>
  Array.from({ length: count }, (_, index) => `function local${index}() { return ${index}; }`).join(
    "\n"
  );

const overloads = [
  "export function parse(value: string): string;",
  "export function parse(value: number): number;",
  "export function parse(value: boolean): boolean;",
  "export function parse(value: Date): Date;",
  "export function parse(value: Uint8Array): Uint8Array;",
  "export function parse(value: unknown): unknown { return value; }",
].join("\n");

const exportFindings = (source: string) =>
  lintFixture(source).filter(
    ({ message }) => message === "Maximum 5 explicit ESM exports per file."
  );

const functionFindings = (source: string) =>
  lintFixture(source).filter(
    ({ message }) => message === "Maximum 8 top-level functions per file."
  );

void test("overload signatures and their implementation share one exported symbol", () => {
  assert.equal(lintFixture(overloads).length, 0);
  assert.equal(lintFixture(`${overloads}\n${values(4)}`).length, 0);
  assert.equal(exportFindings(`${overloads}\n${values(5)}`).length, 1);
  assert.equal(exportFindings(`${overloads}\n${values(6)}`).length, 2);
});

void test("declaration-only overloads and merged declarations share their public names", () => {
  for (const declarations of [
    overloads.replace(/export function parse\(value: unknown\).*$/u, ""),
    "export interface Shape { first: string } export interface Shape { second: number }",
    "export namespace Public { export const first = 1; } export namespace Public { export const second = 2; }",
    "export namespace Public.Nested { export const inside = 1; }",
    "export type Token = string; export const Token = 'token';",
  ]) {
    assert.equal(exportFindings(`${declarations}\n${values(4)}`).length, 0, declarations);
    assert.equal(exportFindings(`${declarations}\n${values(5)}`).length, 1, declarations);
  }
});

void test("distinct value, type, default and namespace exports each use one slot", () => {
  const source = `
    export const value = 1;
    export type TypeName = string;
    export interface Shape { name: string }
    export default 1;
    export namespace Public { export const inside = 1; }
  `;
  assert.equal(lintFixture(source).length, 0);
  assert.equal(exportFindings(`${source}\nexport enum Extra { First }`).length, 1);
  assert.equal(exportFindings(`${source}\nexport * as Extra from './extra.js';`).length, 1);
});

void test("export aliases spend slots for each public name, including default", () => {
  const aliases = `const value = 1;
    export { value as first };
    export { value as second };
    export { value as 'third' };
    export { value as fourth };
    export { value as default };`;
  assert.equal(lintFixture(aliases).length, 0);
  assert.equal(exportFindings(`${aliases}\nexport { value as sixth };`).length, 1);
  assert.equal(exportFindings(`${overloads}\nexport default parse;\n${values(4)}`).length, 1);
});

void test("overload signatures do not spend runtime function slots", () => {
  assert.equal(functionFindings(`${functions(7)}\n${overloads}`).length, 0);
  assert.equal(functionFindings(`${functions(8)}\n${overloads}`).length, 1);
});

void test("only global CommonJS function assignments spend top-level function slots", () => {
  for (const source of [
    `${functions(8)}\nconst module = {}; module.exports = () => 9;`,
    `${functions(8)}\nimport module from './local.js'; module['exports'] = function () {};`,
  ]) {
    assert.equal(functionFindings(source).length, 0, source);
  }

  for (const exported of [
    "module.exports = () => 9;",
    "module['exports'] = function () { return 9; };",
    "export = () => 9;",
    "export function ninth() { return 9; }",
    "export const ninth = () => 9;",
  ]) {
    assert.equal(functionFindings(`${functions(7)}\n${exported}`).length, 0, exported);
    assert.equal(functionFindings(`${functions(8)}\n${exported}`).length, 1, exported);
  }
});
