import assert from "node:assert/strict";
import test from "node:test";

import { cruiseBoundaries } from "./boundary-fixture.mjs";

const account = { name: "account", path: "src/account", entrypoints: ["allowed.js"] };
const links = { "node_modules/account": "src/account" };
const files = {
  "src/account/allowed.js": "export const value = 1;",
  "src/account/private.cjs": "module.exports = 2;",
  "src/account/types.d.ts": "export declare const value: number;",
};

void test("the native check rejects a private require variant even when import resolves publicly", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/account/package.json": JSON.stringify({
        name: "account",
        exports: { import: "./allowed.js", require: "./private.cjs" },
      }),
      "src/main.cjs": 'const account = require("account"); console.log(account);',
    },
    [account],
    { links }
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /private\.cjs.*entrypoints/u);
});

void test("the native check rejects a private runtime target hidden by a public type condition", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/account/package.json": JSON.stringify({
        name: "account",
        exports: { types: "./types.d.ts", default: "./private.cjs" },
      }),
      "src/main.ts": 'import { value } from "account"; export const total = value;',
    },
    [{ ...account, entrypoints: ["types.d.ts"] }],
    { links }
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /private\.cjs.*entrypoints/u);
});

void test("public runtime and declaration variants of one module pass the native check", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/account/package.json": JSON.stringify({
        name: "account",
        exports: { types: "./types.d.ts", import: "./allowed.js", require: "./private.cjs" },
      }),
      "src/main.cjs": 'const account = require("account"); console.log(account);',
      "src/main.ts": 'import { value } from "account"; export const total = value;',
    },
    [{ ...account, entrypoints: ["allowed.js", "private.cjs", "types.d.ts"] }],
    { links }
  );
  assert.equal(result.status, 0, result.output);
});
