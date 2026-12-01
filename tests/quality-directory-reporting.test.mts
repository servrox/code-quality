import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";

import { fixture } from "./quality-lint-pass-fixture.mjs";

const reportSchema = z.object({
  ok: z.boolean(),
  gates: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      error: z.string().optional(),
      findings: z.array(z.object({ file: z.string(), rule: z.string() })).default([]),
    })
  ),
});

void test("directory checks and reports preserve JSON and lint diagnostics for malformed source", (context) => {
  const { configure, write, read, run } = fixture(context);
  configure({ lint: { config: "lint.json" } });
  const unformatted = "export const value=1;\n";
  write("src/valid.mjs", unformatted);
  write("src/invalid.mjs", "export const broken = ;\n");

  for (const mode of ["check", "report"]) {
    const result = run([mode, "--json", "--", "src"]);
    assert.equal(result.status, 1, result.stdout || result.stderr);
    const report = reportSchema.parse(JSON.parse(result.stdout));
    assert.equal(report.ok, false);
    const lint = report.gates.find(({ name }) => name === "lint");
    assert.equal(lint?.status, "failed", result.stdout);
    assert.ok(
      lint.findings.some(({ file }) => file === "src/invalid.mjs"),
      result.stdout
    );
    const format = report.gates.find(({ name }) => name === "format");
    assert.equal(format?.status, "blocked", result.stdout);
    assert.match(format.error ?? "", /src\/invalid\.mjs/u);
    assert.equal(read("src/valid.mjs"), unformatted);
  }
});

for (const name of ["lint", "format"] as const) {
  void test(`directory JSON reports retain the other gate when ${name} configuration is invalid`, (context) => {
    const { configure, write, run } = fixture(context);
    configure({ lint: { config: "lint.json" } });
    write("src/selected.mjs", "export const value=1;debugger;\n");
    write(name === "lint" ? "lint.json" : "fmt.json", "{\n");

    for (const mode of ["check", "report"]) {
      const result = run([mode, "--json", "--", "src"]);
      assert.equal(result.status, 1, result.stdout || result.stderr);
      const report = reportSchema.parse(JSON.parse(result.stdout));
      const failed = report.gates.find((gate) => gate.name === name);
      assert.equal(failed?.status, "blocked", result.stdout);
      assert.ok(failed.error !== undefined && failed.error.length > 0, result.stdout);
      const other = report.gates.find((gate) => gate.name !== name);
      assert.equal(other?.status, "failed", result.stdout);
      assert.ok(other.findings.length > 0, result.stdout);
    }
  });
}
