import assert from "node:assert/strict";
import test from "node:test";

import { lintFixture } from "./helpers.mjs";

const methods = (count: number) =>
  Array.from({ length: count }, (_, index) => `m${index}() {}`).join("\n");

const parameters = (count: number) =>
  Array.from({ length: count }, (_, index) => `public p${index} = () => {}`).join(", ");

const publicFindings = (source: string) =>
  lintFixture(source).filter(({ rule }) => rule === "modularity(max-public-methods)");

void test("callable parameter properties obey the five-six-seven public member boundary", () => {
  for (const [count, expected] of [
    [5, 0],
    [6, 1],
    [7, 2],
  ]) {
    const source = `export class Api { constructor(${parameters(count)}) {} }`;
    assert.equal(publicFindings(source).length, expected, source);
  }
});

void test("public and readonly callable parameter properties share the ordinary method budget", () => {
  for (const modifier of ["public", "readonly", "public readonly"]) {
    const source = `export class Api {
      ${methods(5)}
      constructor(${modifier} sixth = () => {}) {}
    }`;
    assert.equal(publicFindings(source).length, 1, source);
  }
});

void test("parameter property callability follows immutable local aliases and TypeScript wrappers", () => {
  const source = `const implementation = () => {};
    const alias = implementation;
    export default class Api {
      ${methods(3)}
      constructor(
        public fourth = alias,
        readonly fifth = ((alias as () => void)!),
        public sixth = (function () {}) satisfies () => void
      ) {}
    }`;
  assert.equal(publicFindings(source).length, 1);
});

void test("private, protected, ordinary and noncallable constructor parameters spend no slots", () => {
  const source = `export class Api {
    ${methods(5)}
    constructor(
      public signature: () => void,
      private hidden = () => {},
      protected inherited = () => {},
      private readonly internal = () => {},
      ordinary = () => {},
      public label = "api",
      readonly options = { enabled: true }
    ) {}
  }`;
  assert.equal(publicFindings(source).length, 0);
});

void test("parameter properties retain instance-key deduplication and separate static keys", () => {
  const duplicate = `export class Api {
    ${methods(5)}
    constructor(public m0 = () => {}) {}
  }`;
  assert.equal(publicFindings(duplicate).length, 0);
  const separate = `export class Api {
    ${methods(4)}
    static run() {}
    constructor(public run = () => {}) {}
  }`;
  assert.equal(publicFindings(separate).length, 1);
});

void test("type-only exports and private containers do not expose parameter property defaults", () => {
  const source = `class TypeOnly {
    constructor(${parameters(6)}) {}
  }
  export type { TypeOnly };
  class Internal { constructor(${parameters(6)}) {} }
  export const count = 1;`;
  assert.equal(publicFindings(source).length, 0);
});
