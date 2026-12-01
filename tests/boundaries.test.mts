import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import core from "../dependency-cruiser/core.cjs";
import createBoundaryConfig from "../dependency-cruiser/create-boundary-config.cjs";
import { cruiseBoundaries, withBoundaryFiles } from "./boundary-fixture.mjs";

const account = { name: "account", path: "src/account", entrypoints: ["index.ts", "types.d.ts"] };
const orders = { name: "orders", path: "src/orders", entrypoints: ["index.ts"] };
const files = {
  "src/account/index.ts": 'export { value } from "./private.ts";',
  "src/account/private.ts": "export const value = 1; export type Value = number;",
  "src/account/types.d.ts": "export interface Account { id: string; }",
  "src/orders/index.ts": "export const order = 2;",
};

void test("outside consumers use exact public entrypoints while implementations stay cohesive", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/main.ts":
        'import { value } from "./account/index.ts"; import type { Account } from "./account/types.d.ts"; export const account: Account = { id: String(value) };',
      "src/account/helper.ts": 'export { value } from "./private.ts";',
    },
    [account, orders]
  );
  assert.equal(result.status, 0, result.output);
});

void test("external runtime and type imports cannot reach private implementation", () => {
  for (const source of [
    'import { value } from "./account/private.ts"; export const result = value;',
    'import type { Value } from "./account/private.ts"; export type Result = Value;',
    'import { value } from "@account/private.ts"; export const result = value;',
    'import type { Value } from "@account/private.ts"; export type Result = Value;',
    'export type Result = import("./account/private.ts").Value;',
  ]) {
    const result = cruiseBoundaries({ ...files, "src/main.ts": source }, [account]);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /no-private-imports-account/u);
    assert.match(result.output, /src\/main\.ts → src\/account\/private\.ts/u);
  }
});

void test("public entrypoints resolve through TypeScript aliases", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/main.ts": 'export { value } from "@account/index.ts";',
    },
    [account]
  );
  assert.equal(result.status, 0, result.output);
});

void test("workspace package aliases resolve to the declared module's real directory", () => {
  for (const [target, expected] of [
    ["index", 0],
    ["private", 1],
  ]) {
    const result = cruiseBoundaries(
      {
        ...files,
        "src/main.ts": `export { value } from "account-package/${target}";`,
        "src/account/package.json": JSON.stringify({
          name: "account-package",
          version: "1.0.0",
          main: "./index.ts",
        }),
      },
      [account],
      { links: { "node_modules/account-package": "src/account" } }
    );
    assert.equal(result.status, expected, result.output);
    assert.doesNotMatch(result.output, /no-unresolved-boundary-imports/u);
  }
});

void test("reexports, CommonJS require, and literal dynamic imports respect private boundaries", () => {
  for (const [filename, source] of [
    ["src/main.ts", 'export { value } from "./account/private.ts";'],
    ["src/main.ts", 'export * from "./account/private.ts";'],
    ["src/main.ts", 'export type { Value } from "./account/private.ts";'],
    ["src/main.cjs", 'module.exports = require("./account/private.ts");'],
    ["src/main.ts", 'export const load = () => import("./account/private.ts");'],
  ]) {
    const result = cruiseBoundaries({ ...files, [filename]: source }, [account]);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /no-private-imports-account/u);
  }
});

void test("JSDoc import types obey module visibility", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/main.js": '/** @type {import("./account/private.ts").Value} */ export const result = 1;',
    },
    [account]
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /no-private-imports-account/u);
});

void test("ambient import types obey module visibility", () => {
  for (const source of [
    'declare module "consumer" { export type Result = import("./account/private.ts").Value; }',
    'declare module "consumer" { import type { Value } from "@account/private.ts"; export type Result = Value; }',
  ]) {
    const result = cruiseBoundaries({ ...files, "src/main.d.ts": source }, [account]);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /no-private-imports-account/u);
  }
});

void test("dependsOn permits named modules through their public entrypoints", () => {
  const result = cruiseBoundaries(
    { ...files, "src/orders/index.ts": 'export { value } from "../account/index.ts";' },
    [account, { ...orders, dependsOn: ["account"] }]
  );
  assert.equal(result.status, 0, result.output);
});

void test("a nonempty dependsOn list still blocks unlisted modules", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/orders/index.ts":
        'export { value } from "../account/index.ts"; export { payment } from "../payments/index.ts";',
      "src/payments/index.ts": "export const payment = 1;",
    },
    [
      account,
      { ...orders, dependsOn: ["account"] },
      { name: "payments", path: "src/payments", entrypoints: ["index.ts"] },
    ]
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /no-disallowed-dependencies-orders/u);
  assert.match(result.output, /src\/orders\/index\.ts → src\/payments\/index\.ts/u);
  assert.doesNotMatch(result.output, /src\/orders\/index\.ts → src\/account\/index\.ts/u);
});

void test("dependsOn blocks forbidden directions even for public entrypoints and type imports", () => {
  for (const source of [
    'export { value } from "../account/index.ts";',
    'import type { Account } from "../account/types.d.ts"; export type Order = Account;',
  ]) {
    const result = cruiseBoundaries({ ...files, "src/orders/index.ts": source }, [
      account,
      { ...orders, dependsOn: [] },
    ]);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /no-disallowed-dependencies-orders/u);
    assert.doesNotMatch(result.output, /no-private-imports-/u);
  }
});

void test("dependsOn allowlists do not expose private files", () => {
  const result = cruiseBoundaries(
    { ...files, "src/orders/index.ts": 'export { value } from "../account/private.ts";' },
    [account, { ...orders, dependsOn: ["account"] }]
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /no-private-imports-account/u);
  assert.doesNotMatch(result.output, /no-disallowed-dependencies-orders/u);
});

void test("omitting dependsOn leaves directions unrestricted and source cycles are not runtime cycles", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/account/index.ts": 'export { order } from "../orders/index.ts";',
      "src/orders/index.ts": 'export { order } from "../account/index.ts";',
    },
    [account, orders]
  );
  assert.equal(result.status, 0, result.output);
});

void test("dependsOn governs declared modules and permits own implementation and unregistered helpers", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/account/index.ts":
        'import "node:path"; export { value } from "./private.ts"; export { helper } from "../shared/helper.ts";',
      "src/shared/helper.ts": "export const helper = 1;",
    },
    [{ ...account, dependsOn: [] }, orders]
  );
  assert.equal(result.status, 0, result.output);
});

void test("unresolved source imports fail rather than bypassing boundaries", () => {
  for (const source of [
    'export { value } from "@missing/private";',
    'import type { Value } from "./missing.ts"; export type Result = Value;',
  ]) {
    const result = cruiseBoundaries({ ...files, "src/main.ts": source }, [account]);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /no-unresolved-boundary-imports/u);
  }
});

void test("resolved declaration-only packages are valid source imports and node_modules are not followed", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/main.ts": 'import type { External } from "types-only"; export type Result = External;',
      "node_modules/types-only/package.json":
        '{"name":"types-only","version":"1.0.0","types":"index.d.ts"}',
      "node_modules/types-only/index.d.ts":
        'import type { Missing } from "./missing.d.ts"; export interface External { value: Missing; }',
    },
    [account]
  );
  assert.equal(result.status, 0, result.output);
});

void test("type-only package export conditions resolve in the source graph", () => {
  const result = cruiseBoundaries(
    {
      ...files,
      "src/main.ts":
        'import type { External } from "conditional-types"; export type Result = External;',
      "node_modules/conditional-types/package.json": JSON.stringify({
        name: "conditional-types",
        version: "1.0.0",
        exports: { ".": { types: "./entry.d.ts" } },
      }),
      "node_modules/conditional-types/entry.d.ts": "export interface External { id: string; }",
    },
    [account]
  );
  assert.equal(result.status, 0, result.output);
});

void test("module roots and entrypoints are segment-bounded and exact", () => {
  for (const [filename, source, expected] of [
    ["src/account-extra/main.ts", 'export { value } from "../account/private.ts";', 1],
    ["src/main.ts", 'export { value } from "./account/index.ts/private.ts";', 1],
    ["src/main.ts", 'export { value } from "./account-extra/private.ts";', 0],
  ] satisfies [string, string, number][]) {
    const result = cruiseBoundaries(
      {
        "src/account/private.ts": "export const value = 1;",
        "src/account/index.ts/private.ts": "export const value = 1;",
        "src/account-extra/private.ts": "export const value = 1;",
        [filename]: source,
      },
      [account]
    );
    assert.equal(result.status, expected, result.output);
  }
});

void test("literal regex punctuation in roots and entrypoints does not broaden matching", () => {
  const module = {
    name: "literal",
    path: "src/account.v2+old()$",
    entrypoints: ["public.v1+old()$.ts"],
  };
  const result = cruiseBoundaries(
    {
      "src/account.v2+old()$/public.v1+old()$.ts": "export const value = 1;",
      "src/account.v2+old()$/private.ts": "export const value = 1;",
      "src/main.ts": 'export { value } from "./account.v2+old()$/public.v1+old()$.ts";',
      "src/accountXv2old/private.ts": "export const value = 1;",
      "src/other.ts": 'export { value } from "./accountXv2old/private.ts";',
    },
    [module]
  );
  assert.equal(result.status, 0, result.output);
  const forbidden = cruiseBoundaries(
    {
      "src/account.v2+old()$/private.ts": "export const value = 1;",
      "src/main.ts": 'export { value } from "./account.v2+old()$/private.ts";',
    },
    [module]
  );
  assert.equal(forbidden.status, 1, forbidden.output);
  assert.match(forbidden.output, /no-private-imports-literal/u);
});

void test("baseDir is independent of cwd for relative scan roots", () => {
  for (const [target, expected] of [
    ["index.ts", 0],
    ["private.ts", 1],
  ]) {
    const result = cruiseBoundaries(
      { ...files, "src/main.ts": `export { value } from "./account/${target}";` },
      [account],
      { fromParent: true }
    );
    assert.equal(result.status, expected, result.output);
  }
});

void test("an empty entrypoint list keeps a module wholly private", () => {
  const result = cruiseBoundaries(
    { ...files, "src/main.ts": 'export { value } from "./account/index.ts";' },
    [{ ...account, entrypoints: [] }]
  );
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /no-private-imports-account/u);
});

void test("factory uses an absolute baseDir without changing the runtime-only core graph", () => {
  withBoundaryFiles(files, (baseDir) => {
    const cwd = process.cwd();

    try {
      process.chdir(baseDir);
      const config = createBoundaryConfig({ baseDir: ".", modules: [account] });
      assert.equal(config.options.baseDir, path.resolve("."));
      assert.equal(createBoundaryConfig({ modules: [account] }).options.baseDir, process.cwd());
      assert.equal(config.options.tsPreCompilationDeps, true);
      assert.equal(core.options.tsPreCompilationDeps, false);
    } finally {
      process.chdir(cwd);
    }
  });
});

void test("generated configs isolate mutable options from core and other instances", () => {
  withBoundaryFiles(files, (baseDir) => {
    const original = structuredClone(core.options);
    const first = createBoundaryConfig({ baseDir, modules: [account] });
    const second = createBoundaryConfig({ baseDir, modules: [account] });
    const untouched = structuredClone(second.options);

    try {
      first.options.doNotFollow.path = "changed";
      first.options.enhancedResolveOptions.exportsFields.push("custom");
      first.options.enhancedResolveOptions.conditionNames.push("custom");
      assert.deepEqual(core.options, original);
      assert.deepEqual(second.options, untouched);
    } finally {
      Object.assign(core.options, original);
    }
  });
});

void test("missing and non-directory module roots fail closed", () => {
  withBoundaryFiles(files, (baseDir) => {
    for (const root of ["src/accout", "src/account/index.ts"]) {
      assert.throws(
        () => createBoundaryConfig({ baseDir, modules: [{ ...account, path: root }] }),
        /module root/iu
      );
    }
  });
});

void test("module roots with symlinked path segments cannot bypass resolved boundaries", () => {
  withBoundaryFiles(
    files,
    (baseDir) => {
      for (const root of ["src/linked-account", "alias/account"]) {
        assert.throws(
          () => createBoundaryConfig({ baseDir, modules: [{ ...account, path: root }] }),
          /symlink/iu
        );
      }
    },
    { "src/linked-account": "src/account", alias: "src" }
  );
});

void test("a symlinked baseDir is canonicalized before matching module roots", () => {
  withBoundaryFiles(
    files,
    (directory) => {
      const config = createBoundaryConfig({
        baseDir: path.join(directory, "worktree"),
        modules: [account],
      });
      assert.equal(config.options.baseDir, directory);
    },
    { worktree: "." }
  );
});

void test("settings fail closed on missing modules, malformed types, and unknown options", () => {
  withBoundaryFiles(files, (baseDir) => {
    for (const settings of [
      undefined,
      null,
      [],
      {},
      { modules: [] },
      { modules: "account" },
      { modules: [null] },
      { modules: [{ ...account, name: "bad/name" }] },
      { modules: [{ ...account, name: "" }] },
      { modules: [{ ...account, name: 1 }] },
      { modules: [{ ...account, path: false }] },
      { modules: [{ ...account, entrypoints: "index.ts" }] },
      { modules: [{ ...account, entrypoints: [1] }] },
      { modules: [{ ...account, dependsOn: "orders" }] },
      { modules: [{ ...account, dependsOn: [1] }] },
      { modules: [{ ...account, typo: true }] },
      { modules: [account], typo: true },
      { modules: [account], baseDir: 1 },
      { modules: [account], baseDir: "" },
      { modules: [account], baseDir: "\0" },
    ]) {
      const candidate = settings && !Array.isArray(settings) ? { baseDir, ...settings } : settings;
      assert.throws(() => Reflect.apply(createBoundaryConfig, undefined, [candidate]));
    }
  });
});

void test("module paths and entrypoints reject absolute paths, traversal, and glob syntax", () => {
  withBoundaryFiles(files, (baseDir) => {
    for (const invalid of [
      "",
      ".",
      "..",
      "./src/account",
      "../account",
      "/src/account",
      "src/../account",
      "src/./account",
      "src//account",
      "src/account/",
      "C:/account",
      "src\\account",
      "src/*",
      "src/**",
      "src/account?",
      "src/[account]",
      "src/{account,orders}",
      "src/\0account",
      "src/@(account|orders)",
      "src/+(account)",
      "src/!(orders)",
    ]) {
      assert.throws(() =>
        createBoundaryConfig({ baseDir, modules: [{ ...account, path: invalid }] })
      );
      assert.throws(() =>
        createBoundaryConfig({ baseDir, modules: [{ ...account, entrypoints: [invalid] }] })
      );
    }
  });
});

void test("ambiguous module identities and unknown dependency names fail closed", () => {
  withBoundaryFiles(
    { ...files, "src/account/nested/index.ts": "export const value = 1;" },
    (baseDir) => {
      for (const modules of [
        [account, { ...orders, name: "account" }],
        [account, { ...orders, path: "src/account" }],
        [account, { ...orders, path: "src/account/nested" }],
        [{ ...orders, path: "src/account/nested" }, account],
        [{ ...account, dependsOn: ["missing"] }],
        [{ ...account, entrypoints: ["index.ts", "index.ts"] }],
        [account, { ...orders, dependsOn: ["account", "account"] }],
      ]) {
        assert.throws(() => createBoundaryConfig({ baseDir, modules }));
      }
    }
  );
  withBoundaryFiles(
    { ...files, "src/account-extra/index.ts": "export const value = 1;" },
    (baseDir) => {
      assert.doesNotThrow(() =>
        createBoundaryConfig({
          baseDir,
          modules: [account, { ...orders, path: "src/account-extra" }],
        })
      );
    }
  );
});
