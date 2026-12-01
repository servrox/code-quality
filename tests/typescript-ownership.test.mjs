import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { z } from "zod";

import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));

/** @param {import("node:test").TestContext} context - Cleanup context. @param {{ internal?: boolean, consumer?: boolean }} options - Compiler installations. */
const isolatedCompiler = (context, { internal = false, consumer = false } = {}) => {
  const { root } = coverageFixture(context, {
    "tsconfig.json": { include: ["src"] },
    "src/index.ts": "export const value = 1;\n",
    "src/index.mjs": "export const value = 1;\n",
  });
  const provider = path.join(root, "provider");
  mkdirSync(path.join(provider, "node_modules"), { recursive: true });
  for (const name of ["quality", "check", "package.json"]) {
    cpSync(path.join(repository, name), path.join(provider, name), { recursive: true });
  }
  for (const name of ["zod", "oxlint", ...(internal ? ["typescript"] : [])]) {
    symlinkSync(
      realpathSync(path.join(repository, "node_modules", name)),
      path.join(provider, "node_modules", name),
      "dir"
    );
  }
  if (consumer) {
    const installed = path.join(root, "node_modules/typescript");
    mkdirSync(installed, { recursive: true });
    writeFileSync(
      path.join(installed, "package.json"),
      JSON.stringify({ name: "typescript", version: "7.0.2", main: "index.cjs" })
    );
    writeFileSync(
      path.join(installed, "index.cjs"),
      'throw new Error("The consumer compiler must not supply the coverage API.");\n'
    );
  }
  const module = pathToFileURL(path.join(provider, "quality/typescript-coverage.mjs")).href;

  /** @param {string} source - Selected file. @param {boolean} typeAware - Whether coverage is enabled. */
  return (source, typeAware) => {
    const config = { roots: [source], lint: { passes: [{ typeAware }] } };
    const script =
      `import { typeAwareCoverage } from ${JSON.stringify(module)};\n` +
      `console.log(JSON.stringify(typeAwareCoverage(process.cwd(), ${JSON.stringify(config)})));`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: root,
      encoding: "utf-8",
      timeout: 15_000,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);

    return z.array(z.string()).parse(JSON.parse(result.stdout));
  };
};

void test("syntax-only consumers do not load the internal TypeScript compiler", (context) => {
  const coverage = isolatedCompiler(context);

  assert.deepEqual(coverage("src/index.ts", false), []);
});

void test("JavaScript-only type-aware selections do not require TypeScript coverage", (context) => {
  const coverage = isolatedCompiler(context);

  assert.deepEqual(coverage("src/index.mjs", true), []);
});

void test("coverage works without a consumer-owned TypeScript installation", (context) => {
  const coverage = isolatedCompiler(context, { internal: true });

  assert.deepEqual(coverage("src/index.ts", true), []);
});

void test("coverage uses its own compiler when the consumer has native TypeScript 7", (context) => {
  const coverage = isolatedCompiler(context, { internal: true, consumer: true });

  assert.deepEqual(coverage("src/index.ts", true), []);
});

void test("missing internal TypeScript requests a package reinstall instead of a peer", (context) => {
  const coverage = isolatedCompiler(context);
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /internal TypeScript 6\.0\.3.*Reinstall @servrox\/code-quality/u);
});

void test("a consumer compiler cannot replace a missing internal compiler", (context) => {
  const coverage = isolatedCompiler(context, { consumer: true });
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /Reinstall @servrox\/code-quality/u);
});
