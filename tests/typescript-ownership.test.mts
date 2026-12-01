import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { z } from "zod";

import { coverageFixture } from "./typescript-coverage-fixture.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));

const isolatedCompiler = (
  context: TestContext,
  {
    internal = false,
    consumer = false,
  }: {
    internal?: boolean;
    consumer?: boolean;
  } = {}
) => {
  const { root, write } = coverageFixture(context, {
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
      'throw new Error("The consumer compiler must not supply coverage.");\n'
    );
  }
  const module = pathToFileURL(path.join(provider, "quality/typescript-coverage.mjs")).href;

  const coverage = (source: string | string[], typeAware: boolean) => {
    const config = {
      roots: Array.isArray(source) ? source : [source],
      lint: { passes: [{ typeAware }] },
    };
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

  return { coverage, root, write };
};

const compilerFixture = (context: TestContext, script: string) => {
  const fixture = isolatedCompiler(context);
  fixture.write("provider/node_modules/typescript/package.json", {
    name: "typescript",
    version: "7.0.2",
    type: "module",
    main: "index.mjs",
    bin: { tsc: "bin/tsc" },
  });
  fixture.write(
    "provider/node_modules/typescript/index.mjs",
    'throw new Error("Do not load the compiler API");'
  );
  fixture.write(
    "provider/node_modules/typescript/bin/tsc",
    `if (process.argv.includes("--version")) { console.log("Version 7.0.2"); } else { ${script} }`
  );

  return fixture;
};

void test("syntax-only consumers do not load the internal TypeScript compiler", (context) => {
  const { coverage } = isolatedCompiler(context);

  assert.deepEqual(coverage("src/index.ts", false), []);
});

void test("JavaScript-only type-aware selections do not require TypeScript coverage", (context) => {
  const { coverage } = isolatedCompiler(context);

  assert.deepEqual(coverage("src/index.mjs", true), []);
});

void test("coverage works without a consumer-owned TypeScript installation", (context) => {
  const { coverage } = isolatedCompiler(context, { internal: true });

  assert.deepEqual(coverage("src/index.ts", true), []);
});

void test("coverage uses its own compiler when the consumer has native TypeScript 7", (context) => {
  const { coverage } = isolatedCompiler(context, { internal: true, consumer: true });

  assert.deepEqual(coverage("src/index.ts", true), []);
});

void test("missing internal TypeScript requests a package reinstall instead of a peer", (context) => {
  const { coverage } = isolatedCompiler(context);
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /internal TypeScript 7\.0\.2.*Reinstall @servrox\/code-quality/u);
});

void test("a consumer compiler cannot replace a missing internal compiler", (context) => {
  const { coverage } = isolatedCompiler(context, { consumer: true });
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /Reinstall @servrox\/code-quality/u);
});

void test("missing native optional dependencies request a complete package reinstall", (context) => {
  const { coverage, root } = isolatedCompiler(context);
  cpSync(
    realpathSync(path.join(repository, "node_modules/typescript")),
    path.join(root, "provider/node_modules/typescript"),
    { recursive: true }
  );
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /internal TypeScript 7\.0\.2/u);
  assert.match(lines[0], /Reinstall @servrox\/code-quality including optional dependencies/u);
});

void test("an unexpected installed compiler version requests a package reinstall", (context) => {
  const { coverage, write } = compilerFixture(context, "");
  write("provider/node_modules/typescript/package.json", {
    name: "typescript",
    version: "0.0.0",
    bin: { tsc: "bin/tsc" },
  });
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /internal TypeScript 7\.0\.2.*Reinstall/u);
});

void test("a mismatched native binary cannot satisfy the manifest version check", (context) => {
  const { coverage, write } = compilerFixture(context, "");
  write("provider/node_modules/typescript/bin/tsc", 'console.log("Version 0.0.0");');
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /internal TypeScript 7\.0\.2.*Reinstall/u);
});

void test("nonzero CLI exits preserve diagnostics and never become coverage success", (context) => {
  const { coverage } = compilerFixture(
    context,
    'console.error("native inspection failed"); process.exitCode = 17;'
  );
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /could not parse tsconfig\.json.*exited 17.*native inspection failed/u);
});

void test("abnormal CLI exits cannot hide behind an empty-project diagnostic", (context) => {
  const { coverage } = compilerFixture(
    context,
    'console.log("error TS18003: No inputs were found."); process.exitCode = 17;'
  );
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /could not parse tsconfig\.json.*exited 17.*TS18003/u);
});

void test("unexpected successful CLI output fails coverage closed", (context) => {
  const { coverage } = compilerFixture(context, 'console.log("unexpected compiler output");');
  const lines = coverage("src/index.ts", true);

  assert.equal(lines.length, 1);
  assert.match(lines[0], /could not parse tsconfig\.json.*Unexpected TypeScript file listing/u);
});

void test("shared references and directly selected projects are inspected once per config", (context) => {
  const entry = pathToFileURL(path.join(repository, "node_modules/typescript/bin/tsc")).href;
  const { coverage, root, write } = compilerFixture(
    context,
    `
    const { appendFileSync } = await import("node:fs");
    const log = new URL("../../../../inspections.jsonl", import.meta.url);
    appendFileSync(log, JSON.stringify(process.argv.slice(2)) + "\\n");
    await import(${JSON.stringify(entry)});
  `
  );
  write("tsconfig.json", {
    files: [],
    references: [{ path: "./configs/left.json" }, { path: "./configs/right.json" }],
  });
  write("configs/left.json", { files: [], references: [{ path: "../app" }] });
  write("configs/right.json", { files: [], references: [{ path: "../app/tsconfig.json" }] });
  write("app/tsconfig.json", { include: ["../src", "own"] });
  write("app/own/index.ts", "export const value = 1;\n");

  assert.deepEqual(coverage(["src", "app/own"], true), []);
  const calls = readFileSync(path.join(root, "inspections.jsonl"), "utf-8")
    .trim()
    .split("\n")
    .map((line) => z.array(z.string()).parse(JSON.parse(line)));
  for (const config of [
    "tsconfig.json",
    "configs/left.json",
    "configs/right.json",
    "app/tsconfig.json",
  ]) {
    const inspections = calls.filter((args) => args.includes(path.join(root, config)));
    assert.equal(inspections.length, 2, config);
    assert.equal(inspections.filter((args) => args.includes("--listFilesOnly")).length, 1, config);
    assert.equal(inspections.filter((args) => args.includes("--showConfig")).length, 1, config);
  }
});
