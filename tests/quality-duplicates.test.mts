import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import pkg from "../package.json" with { type: "json" };
import { loadConfig } from "../quality/config.mjs";
import { duplicates } from "../quality/graphs.mjs";
import { entryFor } from "../quality/suite.mjs";

const cli = fileURLToPath(new URL("../quality/cli.mjs", import.meta.url));
const entry = entryFor("duplicates", pkg.peerDependencies);
const source = `export function summarize(input) {
  const numbers = input.filter((item) => Number.isFinite(item));
  const total = numbers.reduce((sum, item) => sum + item, 0);
  const count = numbers.length;
  const minimum = numbers.reduce((previous, item) => Math.min(previous, item), Infinity);
  const maximum = numbers.reduce((previous, item) => Math.max(previous, item), -Infinity);
  const average = total / Math.max(count, 1);
  console.log("summary", total, count, minimum, maximum, average);
  return { total, count, minimum, maximum, average };
}
`;
const distinct = `export const defaults = {
  label: "retained root file",
  endpoint: "https://example.com",
  width: 20,
  height: 30,
  enabled: true,
  locale: "en",
  mode: "debug",
  retries: 5,
  delay: 500,
  backoff: 2,
  timeout: 10000,
  concurrency: 4,
  region: "de",
};
`;

const reportSchema = z.object({
  gates: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      checked: z.number().optional(),
      regressions: z.array(z.string()).optional(),
    })
  ),
});

const fixture = (context: TestContext, settings: Record<string, unknown> = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), "quality-duplicate-selection-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });

  const write = (file: string, content: string) => {
    const destination = path.join(root, file);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  };

  write("src/main.mjs", distinct);
  write("package.json", '{"name":"duplicate-selection-test","private":true,"type":"module"}');
  write("oxlint.json", '{"rules":{"no-debugger":"error"}}');
  write("oxfmt.json", '{"printWidth":100}');
  write("knip.json", '{"entry":["src/**/*.mjs"],"project":["src/**/*.mjs"]}');
  write("cruise.cjs", "module.exports = { forbidden: [], options: {} };\n");
  write(
    "code-quality.config.mjs",
    `export default ${JSON.stringify({
      roots: ["src"],
      lint: { config: "oxlint.json" },
      format: { config: "oxfmt.json" },
      deadcode: { config: "knip.json" },
      duplicates: settings,
      architecture: { config: "cruise.cjs" },
    })};\n`
  );

  const scan = async () => {
    const config = await loadConfig(root);
    const gate = config.duplicates;
    assert.equal(gate.exception, undefined);

    if (gate.exception !== undefined) {
      throw new Error("This fixture must scan duplicates.");
    }

    return duplicates(root, entry, gate, { files: gate.roots ?? config.roots });
  };

  return { root, write, scan };
};

void test("default duplicate ignores still exclude nested generated artifacts", async (context) => {
  const { write, scan } = fixture(context);

  for (const directory of ["build", "dist", "generated", "_generated", "coverage"]) {
    write(`src/${directory}/first.mjs`, source);
    write(`src/${directory}/second.mjs`, source);
  }

  write("src/example.gen.mjs", source);

  const result = await scan();
  assert.equal(result.checked, 1);
  assert.equal(result.metrics.clones, 0);
  assert.deepEqual(result.regressions, []);
});

void test("artifactIgnore restores an explicitly selected maintained build directory", async (context) => {
  const { write, scan } = fixture(context, { roots: ["src/build"], artifactIgnore: [] });
  write("src/build/first.mjs", source);
  write("src/build/second.mjs", source);

  const result = await scan();
  assert.equal(result.checked, 2);
  assert.ok(result.metrics.clones > 0);
  assert.match(result.regressions.join("\n"), /Duplicate limit exceeded/u);
});

void test("maintained copies fail the suite in a mixed tree with unrelated source", (context) => {
  const { root, write } = fixture(context, { artifactIgnore: [] });
  write("src/build/first.mjs", source);
  write("src/build/second.mjs", source);

  const result = spawnSync(process.execPath, [cli, "check", "--json"], {
    cwd: root,
    encoding: "utf-8",
    timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const report = reportSchema.parse(JSON.parse(result.stdout));
  const gate = report.gates.find(({ name }) => name === "duplicates");
  assert.equal(gate?.status, "failed");
  assert.equal(gate.checked, 3);
  assert.match(gate.regressions?.join("\n") ?? "", /Duplicate limit exceeded/u);
});

void test("replacement artifact patterns and additive ignores still exclude generated copies", async (context) => {
  const { write, scan } = fixture(context, {
    artifactIgnore: ["**/generated/**"],
    ignore: ["src/build/cache/**"],
  });
  write("src/build/maintained.mjs", source);
  write("src/build/cache/generated.mjs", source);
  write("src/generated/copy.mjs", source);

  const result = await scan();
  assert.equal(result.checked, 2);
  assert.equal(result.metrics.clones, 0);
  assert.deepEqual(result.regressions, []);
});

void test("dependency and VCS trees stay excluded with an empty artifact ignore list", async (context) => {
  const { write, scan } = fixture(context, { artifactIgnore: [] });

  for (const directory of ["node_modules", ".git", ".hg", ".svn"]) {
    write(`src/build/${directory}/first.mjs`, source);
    write(`src/build/${directory}/second.mjs`, source);
  }

  const result = await scan();
  assert.equal(result.checked, 1);
  assert.equal(result.metrics.clones, 0);
});

void test("a selection excluded by the default artifact patterns fails closed", async (context) => {
  const { write, scan } = fixture(context, { roots: ["src/build"] });
  write("src/build/first.mjs", source);
  write("src/build/second.mjs", source);

  await assert.rejects(scan, /no source files|no files|zero files|0 files/iu);
});

void test("a replacement pattern that excludes every source also fails closed", async (context) => {
  const { scan } = fixture(context, { artifactIgnore: ["src/**"] });
  await assert.rejects(scan, /no source files|no files|zero files|0 files/iu);
});

void test("duplicate artifact ignores reject non-array and empty patterns", async (context) => {
  await Promise.all(
    ["src/**", [""]].map(async (artifactIgnore) => {
      const { root } = fixture(context, { artifactIgnore });
      await assert.rejects(loadConfig(root), /artifactIgnore/u);
    })
  );
});
