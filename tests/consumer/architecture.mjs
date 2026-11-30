import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import createBoundaryConfig from "@servrox/code-quality/dependency-cruiser/create-boundary-config";
import manifest from "@servrox/code-quality/package.json" with { type: "json" };

const root = path.resolve("boundary-project");
const modules = [
  { name: "orders", path: "src/orders", entrypoints: ["api.ts"], dependsOn: [] },
  { name: "checkout", path: "src/checkout", entrypoints: ["api.ts"], dependsOn: ["orders"] },
];
const write = (name, contents) => {
  const target = path.join(root, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
};
const writeJson = (name, contents) => write(name, JSON.stringify(contents, null, 2) + "\n");

writeJson("package.json", {
  name: "packed-boundary-example",
  private: true,
  type: "module",
  scripts: { "quality:boundaries": "depcruise --config boundaries.cjs --output-type err-long src" },
  devDependencies: {
    "@servrox/code-quality": manifest.version,
    "dependency-cruiser": manifest.peerDependencies["dependency-cruiser"],
  },
});
writeJson("tsconfig.json", { compilerOptions: { verbatimModuleSyntax: true } });
writeJson("oxlint.json", { categories: { correctness: "off" }, rules: { "no-debugger": "error" } });
writeJson("oxfmt.json", { printWidth: 100 });
writeJson("knip.json", { entry: "src/checkout/api.ts", project: "src/**/*.ts" });
write("runtime.cjs", `const createRuntimeConfig = require("@servrox/code-quality/dependency-cruiser/create-runtime-config");
const shared = createRuntimeConfig();
module.exports = { ...shared, options: { ...shared.options, tsConfig: { fileName: "tsconfig.json" } } };
`);
write("boundaries.cjs", `const createBoundaryConfig = require("@servrox/code-quality/dependency-cruiser/create-boundary-config");
const shared = createBoundaryConfig({ modules: ${JSON.stringify(modules)} });
module.exports = { ...shared, options: { ...shared.options, tsConfig: { fileName: "tsconfig.json" } } };
`);
write("code-quality.config.mjs", `export default ${JSON.stringify({
  roots: ["src"],
  lint: { config: "oxlint.json" },
  format: { config: "oxfmt.json" },
  deadcode: { config: "knip.json" },
  duplicates: {},
  architecture: { config: "runtime.cjs" },
  extensions: ["quality:boundaries"],
})};\n`);
write("src/orders/private.ts", `export const normalize = (value: string): string => {
  const parts = value.trim().split("-");
  const [prefix, ...suffix] = parts;
  const identifier = suffix.join("-");
  if (prefix.length < 2) {
    throw new TypeError("Order prefixes must contain at least two characters.");
  }
  const canonical = prefix.toUpperCase();
  const numeric = Number.parseInt(identifier, 10);
  if (Number.isNaN(numeric)) {
    throw new TypeError("Order identifiers must contain a numeric suffix.");
  }
  return canonical + "-" + numeric.toString().padStart(6, "0");
};
export type OrderId = string;
`);
write("src/orders/api.ts", `import { normalize } from "./private.ts";

export const placeOrder = (id: string): string => normalize(id);
export type { OrderId } from "./private.ts";
`);
mkdirSync(path.join(root, "src/checkout"), { recursive: true });
const config = createBoundaryConfig({ baseDir: root, modules });
assert.equal(config.options.baseDir, root);
assert.equal(config.options.tsPreCompilationDeps, true);
assert.ok(config.forbidden.every(({ name }) => name !== "no-runtime-cycles"));

const cli = fileURLToPath(new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json")));
const formatter = fileURLToPath(new URL("../bin/oxfmt", import.meta.resolve("oxfmt")));
const check = (typeEntry) => {
  write("src/checkout/api.ts", `import type { OrderId as ResultId } from "../orders/api.ts";
import type { OrderId } from "../orders/${typeEntry}.ts";

import { placeOrder } from "../orders/api.ts";

export const checkout = (id: OrderId): ResultId => placeOrder(id);
`);
  const formatted = spawnSync(process.execPath, [formatter, "--config", "oxfmt.json", "--write", "src"], {
    cwd: root, encoding: "utf-8", timeout: 15_000,
  });
  assert.ifError(formatted.error);
  assert.equal(formatted.status, 0, formatted.stderr || formatted.stdout);
  const result = spawnSync(process.execPath, [cli, "check", "--json"], {
    cwd: root, encoding: "utf-8", timeout: 30_000, maxBuffer: 5 * 1024 * 1024,
  });
  assert.ifError(result.error);
  const report = JSON.parse(result.stdout);
  assert.equal(report.complete, typeEntry === "api", result.stderr || result.stdout);
  assert.ok(report.gates.filter(({ name }) => !name.startsWith("extension:")).every(({ status }) => status === "passed"), result.stdout);
  const boundary = report.gates.find(({ name }) => name === "extension:quality:boundaries");
  const runtime = report.gates.find(({ name }) => name === "architecture");
  assert.equal(runtime.status, "passed", JSON.stringify(runtime));
  return { result, boundary };
};

const privateType = check("private");
assert.equal(privateType.result.status, 1, privateType.result.stdout);
assert.equal(privateType.boundary.status, "failed", JSON.stringify(privateType.boundary));
assert.match(privateType.boundary.stdout + privateType.boundary.stderr, /no-private-imports-orders/u);

const publicType = check("api");
assert.equal(publicType.result.status, 0, publicType.result.stderr || publicType.result.stdout);
assert.equal(publicType.boundary.status, "passed", JSON.stringify(publicType.boundary));
console.log("Packed boundary factory blocks private type imports through the full quality check.");
