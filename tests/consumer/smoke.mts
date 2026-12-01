import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeLint } from "@servrox/code-quality/baseline";
import manifest from "@servrox/code-quality/package.json" with { type: "json" };

await Promise.all(
  Object.keys(manifest.exports).map(async (subpath) => {
    const specifier = "@servrox/code-quality/" + subpath.slice(2);
    if (subpath === "./jscpd" || subpath === "./package.json") {
      await import(specifier, { with: { type: "json" } });
    } else {
      await import(specifier);
    }
  })
);

const installedRoot = path.dirname(
  fileURLToPath(import.meta.resolve("@servrox/code-quality/package.json"))
);
assert.equal(manifest.license, "Apache-2.0");
assert.match(
  readFileSync(path.join(installedRoot, "LICENSE"), "utf8"),
  /Apache License\s+Version 2\.0/
);
for (const excluded of ["tests", "scripts", ".github", "tsconfig.json", "oxlint.config.ts"]) {
  assert.equal(
    existsSync(path.join(installedRoot, excluded)),
    false,
    excluded + " must not be packed"
  );
}

for (const directory of [
  "check",
  "quality",
  "src",
  "oxlint",
  "oxfmt",
  "dependency-cruiser",
  "jscpd",
]) {
  for (const file of readdirSync(path.join(installedRoot, directory), {
    recursive: true,
    encoding: "utf8",
  })) {
    assert.ok(
      !/\.[cm]?ts$/u.test(file) || /\.d\.[cm]?ts$/u.test(file),
      `Implementation source was packed: ${directory}/${file}`
    );
  }
}

const oxlint = fileURLToPath(new URL("../bin/oxlint", import.meta.resolve("oxlint")));
const lint = (source: string, profile: string) => {
  writeFileSync("candidate.ts", source);
  writeFileSync(
    "oxlint.config.mjs",
    'import preset from "@servrox/code-quality/oxlint/' +
      profile +
      '";\n' +
      'export default { categories: {correctness: "off"}, extends: [preset] };\n'
  );
  const result = spawnSync(
    process.execPath,
    [oxlint, "--config", "oxlint.config.mjs", "--format=json", "candidate.ts"],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined);
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  return { status: result.status, findings: normalizeLint(JSON.parse(result.stdout)) };
};

for (const count of [8, 9]) {
  const source = Array.from(
    { length: count },
    (_, i) => "function f" + i + "() { return " + i + "; }"
  ).join("\n");
  const result = lint(source, "modularity");
  assert.equal(result.status, count === 8 ? 0 : 1);
  assert.equal(result.findings.length, count - 8);
}

for (const source of [
  'export { value } from "./value.js";',
  'import value from "./value.js"; export default value!;',
  "const value = require(`./value.cjs`) as unknown; export = { value };",
]) {
  const reexport = lint(source, "modularity");
  assert.equal(reexport.status, 1, source);
  assert.ok(
    reexport.findings.some((finding) => finding.rule === "modularity(no-reexports)"),
    source
  );
}

const localAlias = lint(
  "namespace Local { export const value = 1; } import alias = Local.value; export { alias };",
  "modularity"
);
assert.equal(localAlias.status, 0);
assert.equal(localAlias.findings.length, 0);

for (const [source, rule] of [
  [
    'import { persist } from "./storage"; export const save = (order) => persist(order);',
    "no-pass-through-exports",
  ],
  [
    'import { persist } from "./storage"; type Save = {}; const Save = (order) => persist(order); export { Save };',
    "no-pass-through-exports",
  ],
  ["export const save = (draft: boolean) => draft ? preview() : persist();", "no-boolean-selector"],
  ["export class API { a() {} b() {} c() {} d() {} e() {} f() {} }", "max-public-methods"],
  [
    "const method = () => {}; export const api = { a: method, b: method, c: method, d: method, e: method, f: method };",
    "max-public-methods",
  ],
]) {
  const result = lint(source, "modularity");
  assert.equal(result.status, 1, source);
  assert.ok(
    result.findings.some((finding) => finding.rule === "modularity(" + rule + ")"),
    source
  );
}

const adapter = lint(
  'import { persist } from "./storage"; export const save = (order) => persist(validate(order));',
  "modularity"
);
assert.equal(adapter.status, 0);

const privateNamespace = lint(
  'import { persist } from "./storage"; namespace Internal { export const save = (order) => persist(order); } export const version = 1;',
  "modularity"
);
assert.equal(privateNamespace.status, 0);

const strict = lint(
  "const answer = (value) => { const result = value + 1; return result; };",
  "strict"
);
assert.ok(strict.findings.some((finding) => finding.rule === "sonarjs(prefer-immediate-return)"));

const missingContract = lint("export const double = (value: number) => value * 2;", "strict");
assert.ok(
  missingContract.findings.some(
    (finding) => finding.rule === "typescript(explicit-module-boundary-types)"
  )
);
const explicitContract = lint(
  "export const double = (value: number): number => value * 2;",
  "strict"
);
assert.equal(explicitContract.status, 0, JSON.stringify(explicitContract.findings));
const computedImport = lint("const load = () => import(moduleName);", "strict");
assert.ok(computedImport.findings.some((finding) => finding.rule === "import(no-dynamic-require)"));

const antiSlop = lint("const options = { ...(enabled ? { flag: true } : {}) };", "anti-slop");
assert.ok(
  antiSlop.findings.some(
    (finding) => finding.rule === "anti-slop(no-conditional-empty-object-spread)"
  )
);

const runtimeBaseDir = path.join(process.cwd(), "runtime-roots");
const runtimeEntry = path.join(runtimeBaseDir, "entry.mjs");
mkdirSync(runtimeBaseDir);
writeFileSync(
  "runtime-config.mjs",
  'import createRuntimeConfig from "@servrox/code-quality/dependency-cruiser/create-runtime-config";\n' +
    "export default createRuntimeConfig({ baseDir: " +
    JSON.stringify(runtimeBaseDir) +
    " });\n"
);

const depcruise = fileURLToPath(
  new URL("../../bin/dependency-cruiser.mjs", import.meta.resolve("dependency-cruiser"))
);
const cruise = (source: string) => {
  writeFileSync(runtimeEntry, source);
  const result = spawnSync(
    process.execPath,
    [depcruise, "--config", "runtime-config.mjs", "--output-type", "err-long", "entry.mjs"],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined);
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  return { status: result.status, output: result.stdout + result.stderr };
};

const runtimeClean = cruise('import "node:fs";');
assert.equal(runtimeClean.status, 0, runtimeClean.output);
const runtimeTooling = cruise('import "@servrox/code-quality/dependency-cruiser";');
assert.equal(runtimeTooling.status, 1, runtimeTooling.output);
assert.match(runtimeTooling.output, /no-runtime-to-quality-tooling: entry\.mjs →/u);

mkdirSync(path.join(runtimeBaseDir, "orders"));
writeFileSync(
  path.join(runtimeBaseDir, "orders", "index.mjs"),
  'import "./internal.mjs";\nexport const order = 1;\n'
);
writeFileSync(path.join(runtimeBaseDir, "orders", "internal.mjs"), "export const secret = 1;\n");
writeFileSync(
  "runtime-config.mjs",
  'import createRuntimeConfig from "@servrox/code-quality/dependency-cruiser/create-runtime-config";\n' +
    "export default createRuntimeConfig({ baseDir: " +
    JSON.stringify(runtimeBaseDir) +
    ', modules: [{name: "orders", root: "orders", entrypoints: ["index.mjs"]}] });\n'
);
const publicEntry = cruise('import "./orders/index.mjs";');
assert.equal(publicEntry.status, 0, publicEntry.output);
const internalEntry = cruise('import "./orders/internal.mjs";');
assert.equal(internalEntry.status, 1, internalEntry.output);
assert.match(internalEntry.output, /no-internal-imports\/orders/u);

writeFileSync(
  "duplicate-scan.ts",
  Array.from({ length: 20 }, (_, index) => "export const value" + index + " = " + index + ";").join(
    "\n"
  )
);

console.log("Installed exports, plugin resolution and package file allowlist passed.");
