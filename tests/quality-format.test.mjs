import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

const cli = fileURLToPath(new URL("../quality/cli.mjs", import.meta.url));
const unformatted = "export const value=1;\n";
const reportSchema = z.object({
  gates: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      checked: z.number().optional(),
      findings: z.array(z.object({ file: z.string(), rule: z.string() })).optional(),
      error: z.string().optional(),
    })
  ),
});

/** @param {import("node:test").TestContext} context - Fixture cleanup context. */
const fixture = (context) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "quality-format-"));
  context.after(() => {
    rmSync(cwd, { force: true, recursive: true });
  });

  /** @param {string} file - Fixture path. @param {string} content - Fixture contents. */
  const write = (file, content) => {
    writeFileSync(path.join(cwd, file), content);
  };
  write("package.json", '{"type":"module"}\n');
  write("selected.mjs", unformatted);

  const env = { ...process.env, FORCE_COLOR: "3" };
  delete env.NO_COLOR;

  /** @param {...string} args - CLI arguments. */
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf-8", env });

  return { cwd, run, write };
};

/** @param {string} stdout - JSON report output. */
const formatGate = (stdout) => {
  const { gates } = reportSchema.parse(JSON.parse(stdout));
  const gate = gates.find(({ name }) => name === "format");
  assert.ok(gate);

  return gate;
};

void test("report includes plain file paths when Oxfmt uses its defaults with color", (context) => {
  const { run } = fixture(context);
  const result = run("report", "--json", "--", "selected.mjs");
  const gate = formatGate(result.stdout);
  assert.equal(gate.status, "failed", gate.error);
  assert.equal(gate.checked, 1);
  assert.deepEqual(gate.findings, [{ file: "selected.mjs", rule: "format" }]);
  assert.equal(result.status, 0, result.stderr);
});

void test("fix formats only the selected file when Oxfmt uses its defaults", (context) => {
  const { cwd, run, write } = fixture(context);
  write("other.mjs", unformatted);

  const result = run("fix", "--", "selected.mjs");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(readFileSync(path.join(cwd, "selected.mjs"), "utf-8"), "export const value = 1;\n");
  assert.equal(readFileSync(path.join(cwd, "other.mjs"), "utf-8"), unformatted);
});

void test("report blocks malformed source even when another file has formatting findings", (context) => {
  const { run, write } = fixture(context);
  write("invalid.mjs", "export const broken = ;\n");

  const result = run("report", "--json", "--", "selected.mjs", "invalid.mjs");
  assert.equal(result.status, 1, result.stderr);
  const gate = formatGate(result.stdout);
  assert.equal(gate.status, "blocked");
  const diagnostic = gate.error ?? "";
  assert.match(diagnostic, /invalid\.mjs/u);
  assert.equal(diagnostic.includes("\u001B"), false);
});

void test("report blocks a malformed native Oxfmt configuration", (context) => {
  const { run, write } = fixture(context);
  write(".oxfmtrc.json", "{\n");

  const result = run("report", "--json", "--", "selected.mjs");
  assert.equal(result.status, 1, result.stderr);
  const gate = formatGate(result.stdout);
  assert.equal(gate.status, "blocked");
  assert.match(gate.error ?? "", /Failed to load configuration file/u);
});
