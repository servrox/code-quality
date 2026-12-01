import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import createRuntimeConfig from "../dependency-cruiser/create-runtime-config.cjs";

const binary = fileURLToPath(
  new URL("../../bin/dependency-cruiser.mjs", import.meta.resolve("dependency-cruiser"))
);
const factory = new URL("../dependency-cruiser/create-runtime-config.cjs", import.meta.url);
const orders = { name: "orders", root: "src/orders", entrypoints: ["index.ts", "public/query.ts"] };
const orderFiles = {
  "src/orders/index.ts": 'export { value } from "./internal.ts";',
  "src/orders/internal.ts": "export const value = 1; export type Order = { id: string };",
  "src/orders/public/query.ts": 'export { value } from "../internal.ts";',
};
const graphSchema = z.object({
  modules: z.array(z.object({ source: z.string(), dependencies: z.array(z.unknown()) })),
  summary: z.object({
    violations: z.array(
      z.object({
        type: z.string(),
        from: z.string(),
        to: z.string(),
        rule: z.object({ name: z.string(), severity: z.string() }),
      })
    ),
  }),
});

/**
 * @param {string} directory - Temporary consumer root.
 * @param {Record<string, string>} files - Fixture paths and contents.
 */
const writeFixture = (directory, files) => {
  for (const [name, contents] of Object.entries(files)) {
    const target = path.join(directory, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
};

/**
 * @param {string} directory - CLI working directory.
 * @param {string} root - Scan root relative to baseDir or an absolute path.
 * @param {string} reporter - Dependency Cruiser output format.
 */
const runCruise = (directory, root, reporter) => {
  const result = spawnSync(
    process.execPath,
    [binary, "--config", "dependency-cruiser.config.mjs", "--output-type", reporter, root],
    { cwd: directory, encoding: "utf-8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined);
  assert.notEqual(result.status, null, result.stderr);
  if (reporter === "json") {
    assert.equal(result.status, 0, result.stderr);
  }
  return result;
};

/**
 * @param {Record<string, string>} files - Runtime graph fixture.
 * @param {object[]} modules - Declared module boundaries.
 * @param {{ fromParent?: boolean; absoluteBaseDir?: boolean }} settings - Graph root selection.
 */
const cruiseFixture = (files, modules = [orders], settings = {}) => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-boundaries-"));
  const consumer = settings.fromParent === true ? path.join(directory, "consumer") : directory;
  try {
    writeFixture(consumer, {
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          module: "ESNext",
          verbatimModuleSyntax: true,
          paths: { "@orders": ["./src/orders/index.ts"], "@orders/*": ["./src/orders/*"] },
        },
      }),
      ...files,
    });
    writeFileSync(
      path.join(directory, "dependency-cruiser.config.mjs"),
      `import createRuntimeConfig from ${JSON.stringify(factory.href)};\n` +
        `const config = createRuntimeConfig(${JSON.stringify({ baseDir: settings.fromParent === true && settings.absoluteBaseDir !== true ? "consumer" : consumer, modules })});\n` +
        `export default { ...config, options: { ...config.options, tsConfig: { fileName: ${JSON.stringify(path.join(consumer, "tsconfig.json"))} } } };\n`
    );
    const result = runCruise(directory, "src", "err-long");
    const json = runCruise(directory, "src", "json");
    const graph = graphSchema.parse(JSON.parse(json.stdout));
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      graph,
      violations: graph.summary.violations,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

void test("outside runtime imports of module internals fail with the module's error rule", () => {
  const result = cruiseFixture({
    ...orderFiles,
    "src/client.ts": 'import "./orders/internal.ts";',
  });
  assert.equal(result.status, 1, result.output);
  assert.deepEqual(result.violations, [
    {
      type: "dependency",
      from: "src/client.ts",
      to: "src/orders/internal.ts",
      rule: { name: "no-internal-imports/orders", severity: "error" },
    },
  ]);
});

void test("public entrypoints, imports inside a module, and unrelated modules pass", () => {
  const result = cruiseFixture({
    ...orderFiles,
    "src/client.ts": 'import "./orders/index.ts"; import "./orders/public/query.ts";',
    "src/orders/worker.ts": 'import "./internal.ts"; import "../other/private.ts";',
    "src/other/private.ts": "export const value = 2;",
    "src/other/worker.ts": 'import "./private.ts";',
  });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.violations, []);
});

void test("resolved aliases respect boundaries when baseDir differs from cwd", () => {
  for (const absoluteBaseDir of [false, true]) {
    const result = cruiseFixture(
      {
        ...orderFiles,
        "src/allowed.ts": 'import "@orders"; import "@orders/public/query";',
        "src/blocked.ts": 'import "@orders/internal";',
        "src/orders/worker.ts": 'import "@orders/internal";',
      },
      [orders],
      { fromParent: true, absoluteBaseDir }
    );
    assert.equal(result.status, 1, result.output);
    assert.deepEqual(result.violations, [
      {
        type: "dependency",
        from: "src/blocked.ts",
        to: "src/orders/internal.ts",
        rule: { name: "no-internal-imports/orders", severity: "error" },
      },
    ]);
  }
});

void test("roots are anchored and similar source prefixes cannot bypass a boundary", () => {
  const result = cruiseFixture({
    ...orderFiles,
    "src/orders-extra/client.ts": 'import "../orders/internal.ts";',
    "src/wrapper/src/orders/client.ts": 'import "../../../orders/internal.ts";',
    "src/wrapper/src/orders/internal.ts": "export const other = 1;",
    "src/orders-extra/private.ts": "export const extra = 1;",
    "src/allowed.ts":
      'import "./orders-extra/private.ts"; import "./wrapper/src/orders/internal.ts";',
  });
  assert.equal(result.status, 2, result.output);
  assert.deepEqual(
    result.violations
      .map(({ from, rule }) => [from, rule.name])
      .toSorted(([left], [right]) => left.localeCompare(right)),
    [
      ["src/orders-extra/client.ts", "no-internal-imports/orders"],
      ["src/wrapper/src/orders/client.ts", "no-internal-imports/orders"],
    ]
  );
});

void test("entrypoints match whole literal paths rather than prefixes or regex patterns", () => {
  const result = cruiseFixture(
    {
      ...orderFiles,
      "src/orders/api.v1.ts": "export const api = 1;",
      "src/orders/apiXv1.ts": "export const privateApi = 1;",
      "src/orders/index.ts.extra.ts": "export const extra = 1;",
      "src/allowed.ts": 'import "./orders/api.v1.ts"; import "./orders/index.ts";',
      "src/blocked.ts": 'import "./orders/apiXv1.ts"; import "./orders/index.ts.extra.ts";',
    },
    [{ ...orders, entrypoints: ["index.ts", "api.v1.ts"] }]
  );
  assert.equal(result.status, 2, result.output);
  assert.deepEqual(result.violations.map(({ to }) => to).toSorted(), [
    "src/orders/apiXv1.ts",
    "src/orders/index.ts.extra.ts",
  ]);
});

void test("regex metacharacters in roots and entrypoints are literal", () => {
  const root = "src/orders.[v2]+(draft){a}^$";
  const entrypoint = "api.[v1]+(public){b}^$.ts";
  const result = cruiseFixture(
    {
      [`${root}/${entrypoint}`]: 'import "./internal.ts";',
      [`${root}/internal.ts`]: "export const value = 1;",
      [`${root}/worker.ts`]: 'import "./internal.ts";',
      "src/ordersXv2/internal.ts": "export const other = 1;",
      "src/allowed.ts": `import "./${root.slice(4)}/${entrypoint}"; import "./ordersXv2/internal.ts";`,
      "src/blocked.ts": `import "./${root.slice(4)}/internal.ts";`,
    },
    [{ name: "literal", root, entrypoints: [entrypoint] }]
  );
  assert.equal(result.status, 1, result.output);
  assert.deepEqual(result.violations, [
    {
      type: "dependency",
      from: "src/blocked.ts",
      to: `${root}/internal.ts`,
      rule: { name: "no-internal-imports/literal", severity: "error" },
    },
  ]);
});

void test("each declared module protects its own internals while allowing public imports", () => {
  const result = cruiseFixture(
    {
      ...orderFiles,
      "src/orders/worker.ts": 'import "../orders-extra/index.ts";',
      "src/orders-extra/index.ts": 'import "./private.ts";',
      "src/orders-extra/private.ts": "export const value = 2;",
      "src/orders-extra/worker.ts": 'import "../orders/internal.ts";',
      "src/client.ts": 'import "./orders-extra/private.ts";',
    },
    [orders, { name: "other", root: "src/orders-extra", entrypoints: ["index.ts"] }]
  );
  assert.equal(result.status, 2, result.output);
  assert.deepEqual(result.violations.map(({ rule }) => rule.name).toSorted(), [
    "no-internal-imports/orders",
    "no-internal-imports/other",
  ]);
});

void test("erased type-only imports stay outside the runtime boundary preset", () => {
  const result = cruiseFixture({
    ...orderFiles,
    "src/client.ts":
      'import type { Order } from "./orders/internal.ts"; export type Result = { order: Order };',
    "src/reexport.ts": 'export type { Order } from "./orders/internal.ts";',
  });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.violations, []);
  assert.deepEqual(
    result.graph.modules.find(({ source }) => source === "src/client.ts").dependencies,
    []
  );
});

void test("module boundaries are optional and preserve all existing runtime rules and options", () => {
  const legacy = createRuntimeConfig();
  assert.deepEqual(createRuntimeConfig({ modules: [] }), legacy);
  const config = createRuntimeConfig({ modules: [orders] });
  assert.deepEqual(config.options, legacy.options);
  assert.equal(config.options.tsPreCompilationDeps, false);
  assert.deepEqual(config.forbidden.slice(0, legacy.forbidden.length), legacy.forbidden);
  assert.equal(config.forbidden.length, legacy.forbidden.length + 1);
});

void test("malformed modules and missing or empty fields fail at configuration creation", () => {
  /** @type {undefined[]} */
  const sparse = [];
  sparse.length = 1;
  for (const modules of [null, false, "orders", {}, [null], [undefined], [[]], sparse]) {
    assert.throws(() => createRuntimeConfig({ modules }), TypeError);
  }
  for (const invalid of [undefined, null, false, 0, {}, [], "", " ", " orders "]) {
    assert.throws(
      () => createRuntimeConfig({ modules: [{ ...orders, name: invalid }] }),
      TypeError
    );
  }
  for (const entrypoints of [undefined, null, "index.ts", [], [null], [undefined], [""], sparse]) {
    assert.throws(() => createRuntimeConfig({ modules: [{ ...orders, entrypoints }] }), TypeError);
  }
  assert.throws(() => createRuntimeConfig({ modules: [{}] }), TypeError);
  assert.throws(
    () => createRuntimeConfig({ modules: [{ ...orders, entrypoint: "typo.ts" }] }),
    TypeError
  );
});

void test("roots and entrypoints reject absolute, traversal, dot and non-normalized paths", () => {
  const invalidPaths = [
    undefined,
    null,
    false,
    0,
    {},
    [],
    "",
    " ",
    ".",
    "..",
    "./src",
    "../src",
    "src/..",
    "src/../orders",
    "src/./orders",
    "src//orders",
    "src/",
    "/src/orders",
    "//server/orders",
    "C:/src/orders",
    "C:orders",
    "C:\\src\\orders",
    "\\server\\orders",
    "src\\orders",
    "src/ orders",
    "src/orders ",
    "src/\u0000orders",
    "src/orders\n",
  ];
  for (const invalid of invalidPaths) {
    assert.throws(
      () => createRuntimeConfig({ modules: [{ ...orders, root: invalid }] }),
      TypeError
    );
    assert.throws(
      () => createRuntimeConfig({ modules: [{ ...orders, entrypoints: [invalid] }] }),
      TypeError
    );
  }
});

void test("duplicate names, roots, entrypoints and nested roots fail rather than weaken rules", () => {
  for (const other of [
    { ...orders, root: "src/other" },
    { ...orders, name: "other" },
    { ...orders, name: "child", root: "src/orders/child" },
    { ...orders, name: "parent", root: "src" },
  ]) {
    for (const modules of [
      [orders, other],
      [other, orders],
    ]) {
      assert.throws(() => createRuntimeConfig({ modules }), TypeError);
    }
  }
  assert.throws(
    () => createRuntimeConfig({ modules: [{ ...orders, entrypoints: ["index.ts", "index.ts"] }] }),
    TypeError
  );
});

for (const [link, target] of [
  ["src/orders", "real/orders"],
  ["src/orders/index.js", "src/orders/implementation.js"],
  ["src", "real"],
  ["src/orders/public", "real/public"],
  ["src/orders", "missing/orders"],
  ["src/orders/index.js", "missing/index.js"],
  ["src", "missing/src"],
  ["src/orders/public", "missing/public"],
]) {
  void test(`module boundaries reject symbolic link ${link} -> ${target}`, () => {
    const directory = mkdtempSync(path.join(tmpdir(), "quality-boundary-symlink-"));
    try {
      const implementation = target.endsWith(".js") ? target : `${target}/index.js`;
      if (!target.startsWith("missing/")) {
        writeFixture(directory, {
          [implementation]: "export const value = 1;",
          [path.join(path.dirname(implementation), "internal.js")]: "export const secret = 2;",
        });
      }
      const linkPath = path.join(directory, link);
      mkdirSync(path.dirname(linkPath), { recursive: true });
      symlinkSync(path.join(directory, target), linkPath, target.endsWith(".js") ? "file" : "dir");
      const modules = [{ ...orders, entrypoints: ["index.js", "public/index.js"] }];
      assert.throws(() => createRuntimeConfig({ baseDir: directory, modules }), {
        name: "TypeError",
        message: /symbolic link/iu,
      });
      assert.doesNotThrow(() => createRuntimeConfig({ baseDir: directory }));
      assert.doesNotThrow(() => createRuntimeConfig({ baseDir: directory, modules: [] }));
      writeFixture(directory, {
        "client.js": `import "./src/orders/${target.endsWith(".js") ? "index.js" : "internal.js"}";`,
        "dependency-cruiser.config.mjs":
          `import createRuntimeConfig from ${JSON.stringify(factory.href)};\n` +
          `export default createRuntimeConfig(${JSON.stringify({ baseDir: directory, modules })});\n`,
      });
      const result = runCruise(directory, "client.js", "err-long");
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /symbolic link/iu);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
}

void test("symbolic filesystem ancestors outside baseDir and nonexistent literals remain supported", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-boundary-ancestor-"));
  try {
    writeFixture(path.join(directory, "real/repository"), orderFiles);
    symlinkSync(path.join(directory, "real"), path.join(directory, "alias"), "dir");
    const baseDir = path.join(directory, "alias/repository");
    assert.doesNotThrow(() => createRuntimeConfig({ baseDir, modules: [orders] }));
    assert.doesNotThrow(() =>
      createRuntimeConfig({ baseDir: `${baseDir}/future`, modules: [orders] })
    );
    assert.doesNotThrow(() =>
      createRuntimeConfig({
        baseDir,
        modules: [{ ...orders, root: "future/orders", entrypoints: ["public/index.js"] }],
      })
    );
    assert.doesNotThrow(() =>
      createRuntimeConfig({
        baseDir,
        modules: [{ ...orders, entrypoints: ["future/public/index.js"] }],
      })
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

void test("TypeScript consumers can declare boundaries and retain the existing factory API", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "quality-boundary-types-"));
  try {
    const consumer = path.join(directory, "consumer.mts");
    writeFileSync(
      consumer,
      `
      import createRuntimeConfig from ${JSON.stringify(fileURLToPath(factory))};
      const modules = [{ name: "orders", root: "src/orders", entrypoints: ["index.ts"] }] as const;
      createRuntimeConfig();
      createRuntimeConfig({ baseDir: "/repo" });
      const config = createRuntimeConfig({ baseDir: "/repo", modules });
      const baseDir: string = config.options.baseDir;
      config.forbidden.map(rule => rule.name);
      // @ts-expect-error Entrypoints are required.
      createRuntimeConfig({ modules: [{ name: "orders", root: "src/orders" }] });
      // @ts-expect-error Roots are literal strings.
      createRuntimeConfig({ modules: [{ name: "orders", root: /orders/, entrypoints: ["index.ts"] }] });
      // @ts-expect-error Entrypoints are an array of literal strings.
      createRuntimeConfig({ modules: [{ name: "orders", root: "src/orders", entrypoints: "index.ts" }] });
    `
    );
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../bin/tsc", import.meta.resolve("typescript"))),
        "--noEmit",
        "--strict",
        "--module",
        "NodeNext",
        "--target",
        "ES2024",
        "--types",
        "node",
        "--typeRoots",
        fileURLToPath(new URL("../node_modules/@types", import.meta.url)),
        consumer,
      ],
      { cwd: directory, encoding: "utf-8", timeout: 30_000 }
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
