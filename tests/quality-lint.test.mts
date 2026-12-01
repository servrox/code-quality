import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { lint } from "../quality/analysis.mjs";
import { createBaseline, findRegressions } from "../src/baseline.mjs";

const rule = "oxlint(unclassified-diagnostic)";

const fixture = (context: TestContext) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "quality-lint-"));
  context.after(() => {
    rmSync(cwd, { force: true, recursive: true });
  });
  writeFileSync(path.join(cwd, "package.json"), '{"type":"module"}\n');
  return cwd;
};

void test("lint preserves mixed diagnostics and treats absent coordinates as metadata", (context) => {
  const cwd = fixture(context);
  const entry = path.join(cwd, "fake-oxlint.mjs");
  const diagnostics = [
    {
      filename: "source.ts",
      message: "Unused oxlint-disable directive",
      labels: [{ span: { line: null, column: null } }],
    },
    {
      filename: "source.ts",
      code: "eslint(no-debugger)",
      message: "Unexpected debugger",
      help: "Remove the debugger statement",
      labels: [{ span: { line: 2, column: 1 } }],
    },
  ];
  writeFileSync(
    entry,
    `console.log(JSON.stringify(${JSON.stringify({ diagnostics, number_of_files: 1 })})); process.exitCode = 1;\n`
  );

  const { findings } = lint(cwd, entry, {}, { files: ["source.ts"] });
  assert.equal(findings.length, 2);
  assert.equal(findings[0].rule, rule);
  assert.equal(findings[0].rawMessage, diagnostics[0].message);
  assert.equal(findings[0].location, undefined);
  assert.deepEqual(findings[1].location, { line: 2, column: 1 });
  assert.equal(findings[1].help, diagnostics[1].help);
  assert.equal(findings[1].message, diagnostics[1].message);
  assert.throws(() => createBaseline(findings), /unclassified Oxlint/u);
  const baseline = createBaseline(findings.slice(1));
  assert.deepEqual(
    findRegressions(findings, baseline).map((finding) => finding.rule),
    [rule]
  );
});

void test("report lists unused directives while check rejects them", (context) => {
  const cwd = fixture(context);
  const cli = fileURLToPath(new URL("../quality/cli.mjs", import.meta.url));
  writeFileSync(
    path.join(cwd, ".oxlintrc.json"),
    '{"options":{"reportUnusedDisableDirectives":"error"},"rules":{"no-debugger":"error"}}\n'
  );
  writeFileSync(
    path.join(cwd, "source.mjs"),
    "// oxlint-disable-next-line no-debugger\nexport const value = 1;\ndebugger;\n"
  );

  const run = (...args: string[]) =>
    spawnSync(process.execPath, [cli, ...args, "--", "source.mjs"], { cwd, encoding: "utf-8" });

  const report = run("report", "--json");
  assert.equal(report.status, 0, report.stdout || report.stderr);
  const parsed = z
    .object({
      ok: z.boolean(),
      gates: z.array(z.object({ findings: z.array(z.object({ rule: z.string() })) })),
    })
    .parse(JSON.parse(report.stdout));
  assert.equal(parsed.ok, false);
  assert.deepEqual(
    parsed.gates[0].findings.map(({ rule: id }) => id).toSorted(),
    ["eslint(no-debugger)", rule].toSorted()
  );
  assert.equal(run("check").status, 1);
});

void test("a malformed tool payload still blocks lint", (context) => {
  const cwd = fixture(context);
  const entry = path.join(cwd, "fake-oxlint.mjs");
  writeFileSync(entry, 'console.log("{}"); process.exitCode = 2;\n');
  assert.throws(() => lint(cwd, entry, {}, { files: ["source.ts"] }));
});

void test("native plugin initialization failures retain their actionable tool detail", (context) => {
  const cwd = fixture(context);
  const entry = fileURLToPath(new URL("bin/oxlint", import.meta.resolve("oxlint/package.json")));
  writeFileSync(path.join(cwd, ".oxlintrc.json"), '{"jsPlugins":["./missing-plugin.mjs"]}\n');
  writeFileSync(path.join(cwd, "source.mjs"), "export const value = 1;\n");

  assert.throws(() => lint(cwd, entry, {}, { files: ["source.mjs"] }), /Failed to load JS plugin/u);
});
