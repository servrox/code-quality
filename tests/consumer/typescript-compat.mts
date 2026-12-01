import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { gateNamed, parseReport } from "./report.mjs";

const root = process.cwd();
const website = path.join(root, "website");
const manifestFile = path.join(root, "package.json");
const websiteFile = path.join(website, "package.json");
const manifest = JSON.parse(readFileSync(manifestFile, "utf-8"));
const websiteManifest = readFileSync(websiteFile, "utf-8");
const rootCompiler = manifest.devDependencies.typescript;
const websiteCompiler = JSON.parse(websiteManifest).devDependencies.typescript;
const cli = fileURLToPath(
  new URL("quality/cli.mjs", import.meta.resolve("@servrox/code-quality/package.json"))
);
const manager = process.env.npm_execpath;
assert.ok(manager, "Run the consumer test through pnpm.");

const execute = (command: string, args: string[], cwd = root) => {
  const result = spawnSync(command, args, { cwd, encoding: "utf-8", timeout: 30_000 });
  assert.ifError(result.error);
  return result;
};
const quality = (args: string[]) => execute(process.execPath, [cli, ...args]);
const write = (name: string, value: unknown) => {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
};

assert.equal(createRequire(manifestFile)("typescript/package.json").version, rootCompiler);
assert.equal(createRequire(websiteFile)("typescript/package.json").version, websiteCompiler);

const setup = quality(["setup", "--apply"]);
assert.equal(setup.status, 0, setup.stderr || setup.stdout);
assert.equal(
  JSON.parse(readFileSync(manifestFile, "utf-8")).devDependencies.typescript,
  rootCompiler
);
assert.equal(readFileSync(websiteFile, "utf-8"), websiteManifest);

const project = {
  compilerOptions: { strict: true, noEmit: true, target: "ES2024", module: "NodeNext", types: [] },
  include: ["src"],
};
write("tsconfig.json", project);
write("website/tsconfig.json", project);
write("src/index.ts", "export const value: number = 42;\n");
write("website/src/index.ts", 'export const title: string = "compatibility";\n');
write("oxlint.json", { rules: { "no-debugger": "error" } });
write("oxfmt.json", {});
write("knip.json", { entry: ["src/index.ts", "website/src/index.ts"] });
write("architecture.cjs", "module.exports = { forbidden: [], options: {} };\n");
write(
  "code-quality.config.mjs",
  `export default ${JSON.stringify({
    roots: ["src", "website/src"],
    lint: { config: "oxlint.json", typeAware: true },
    format: { config: "oxfmt.json" },
    deadcode: { config: "knip.json" },
    duplicates: {},
    architecture: { config: "architecture.cjs" },
  })};\n`
);

for (const [cwd, version] of [
  [root, rootCompiler],
  [website, websiteCompiler],
]) {
  const compiler = execute(manager, ["exec", "tsc", "--version"], cwd);
  assert.equal(compiler.status, 0, compiler.stderr || compiler.stdout);
  assert.equal(compiler.stdout.trim(), `Version ${version}`);
  const checked = execute(manager, ["exec", "tsc", "--project", "tsconfig.json"], cwd);
  assert.equal(checked.status, 0, checked.stderr || checked.stdout);
}

const covered = quality(["doctor", "--json"]);
assert.equal(covered.status, 0, covered.stderr || covered.stdout);
assert.equal(JSON.parse(covered.stdout).ok, true, covered.stdout);

write("website/src/included.ts", "export const included = true;\n");
write("website/tsconfig.json", { ...project, include: ["src/included.ts"] });
const uncovered = quality(["doctor", "--json"]);
assert.equal(uncovered.status, 1, uncovered.stderr || uncovered.stdout);
const coverage = gateNamed(parseReport(uncovered.stdout), "typescript");
assert.equal(coverage.status, "blocked", uncovered.stdout);
assert.match(coverage.error ?? "", /website\/src\/index\.ts.*outside website\/tsconfig\.json/u);

console.log(
  `Packed setup/doctor preserve TypeScript ${rootCompiler} and the website's TypeScript ${websiteCompiler} lane.`
);
