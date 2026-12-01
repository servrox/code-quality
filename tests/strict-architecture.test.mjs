import assert from "node:assert/strict";
import test from "node:test";

import { lintFixture } from "./helpers.mjs";

/** @param {string} source - Consumer source. @param {string} filename - Module syntax. */
const boundaryFindings = (source, filename = "example.ts") =>
  lintFixture(source, filename, "strict").filter(
    ({ rule }) => rule === "typescript(explicit-module-boundary-types)"
  );

/** @param {string} source - Consumer source. @param {string} filename - Module syntax. */
const dynamicFindings = (source, filename = "example.mjs") =>
  lintFixture(source, filename, "strict").filter(
    ({ rule }) => rule === "import(no-dynamic-require)"
  );

void test("strict requires exported TypeScript return contracts across supported extensions", () => {
  for (const filename of ["example.ts", "example.tsx", "example.mts", "example.cts"]) {
    assert.equal(
      boundaryFindings("export function double(value: number) { return value * 2; }", filename)
        .length,
      1,
      filename
    );
    assert.equal(
      boundaryFindings(
        "export function double(value: number): number { return value * 2; }",
        filename
      ).length,
      0,
      filename
    );
  }
});

void test("strict requires typed public arguments and rejects explicit any", () => {
  for (const argument of ["value", "value: any"]) {
    assert.equal(
      boundaryFindings(`export function name(${argument}): string { return String(value); }`)
        .length,
      1,
      argument
    );
  }
  assert.equal(
    boundaryFindings("export function name(value: unknown): string { return String(value); }")
      .length,
    0
  );
});

void test("strict checks default exports, exported bindings and public class methods", () => {
  for (const source of [
    "export default function double(value: number) { return value * 2; }",
    "function double(value: number) { return value * 2; } export { double };",
    "export const double = (value: number) => value * 2;",
    "export = function double(value: number) { return value * 2; };",
    "export class Counter { value() { return 1; } }",
  ]) {
    assert.equal(boundaryFindings(source).length, 1, source);
  }
});

void test("strict preserves inference for private helpers and contextual implementations", () => {
  for (const source of [
    "function double(value) { return value * 2; }",
    "export const double: (value: number) => number = value => value * 2;",
    "export const double = ((value: number) => value * 2) satisfies (value: number) => number;",
    "export function doubles(values: number[]): number[] { return values.map(value => value * 2); }",
    "export class Counter { value(): number { return this.read(); } private read() { return 1; } }",
  ]) {
    assert.equal(boundaryFindings(source).length, 0, source);
  }
});

void test("strict leaves JavaScript public contracts to the consumer's existing checks", () => {
  for (const filename of ["example.js", "example.jsx", "example.mjs"]) {
    assert.equal(
      boundaryFindings("export function double(value) { return value * 2; }", filename).length,
      0,
      filename
    );
  }
  assert.equal(
    boundaryFindings(
      "module.exports = function double(value) { return value * 2; };",
      "example.cjs"
    ).length,
    0
  );
});

void test("native boundary contracts do not infer CommonJS assignments or factory-produced exports", () => {
  for (const [source, filename] of [
    ["module.exports = function double(value: number) { return value * 2; };", "example.cts"],
    ["export const double = createFunction((value: number) => value * 2);", "example.ts"],
  ]) {
    assert.equal(boundaryFindings(source, filename).length, 0, source);
  }
});

void test("strict rejects computed CommonJS and ESM module specifiers", () => {
  for (const [source, filename] of [
    ["const value = require(moduleName);", "example.cjs"],
    [`const value = require(\`./\${moduleName}.cjs\`);`, "example.cts"],
    ["const load = () => import(moduleName);", "example.mjs"],
    [`const load = () => import(\`./\${moduleName}.js\`);`, "example.mts"],
  ]) {
    assert.equal(dynamicFindings(source, filename).length, 1, source);
  }
});

void test("strict accepts literal module loading and explicit lazy-loading registries", () => {
  for (const [source, filename] of [
    ['const value = require("./value.cjs");', "example.cjs"],
    ["const value = require(`./value.cjs`);", "example.cts"],
    ['const load = () => import("./value.js");', "example.mjs"],
    ["const load = () => import(`./value.js`);", "example.mts"],
    ['const loaders = { value: () => import("./value.js") };', "example.ts"],
  ]) {
    assert.equal(dynamicFindings(source, filename).length, 0, source);
  }
});

void test("native module-argument checks require literal syntax even for assertions or local require", () => {
  for (const source of [
    'const value = require("./value.cjs" as const);',
    "function invoke(require) { return require(moduleName); }",
  ]) {
    assert.equal(dynamicFindings(source, "example.ts").length, 1, source);
  }
});
