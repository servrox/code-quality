import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

const cli = fileURLToPath(new URL("../quality/cli.mjs", import.meta.url));

const source = `export const calculate = (first, second, third) => {
  const weight = first * 100;
  const tens = second * 10;
  const absolute = Math.abs(third);
  const result = weight + tens + absolute;
  console.log("Weighted input", result);
  console.log("Intermediate values", { weight, tens, absolute });
  console.log("Original values", first, second, third);
  console.log("Result is positive", result >= 0);
  return result;
};
`;

const reportSchema = z.object({
  complete: z.boolean(),
  ok: z.boolean(),
  gates: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      error: z.string().optional(),
      findings: z.array(z.object({ rule: z.string() })).optional(),
      regressions: z.array(z.unknown()).optional(),
    })
  ),
});

/** @param {import("node:test").TestContext} context - Fixture cleanup context. */
const fixture = (context) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "quality-suite-"));
  context.after(() => {
    rmSync(cwd, { force: true, recursive: true });
  });

  /** @param {string} file - Fixture path. @param {string} content - File contents. */
  const write = (file, content) => {
    writeFileSync(path.join(cwd, file), content);
  };
  mkdirSync(path.join(cwd, "src"));
  write("src/index.mjs", source);
  write("package.json", JSON.stringify({ name: "quality-test", type: "module", private: true }));
  write("oxlint.json", JSON.stringify({ rules: { "no-debugger": "error" } }));
  write("oxfmt.json", JSON.stringify({ printWidth: 100 }));
  write("knip.json", JSON.stringify({ entry: "src/index.mjs", project: "src/**/*.mjs" }));
  write("cruise.cjs", "module.exports = { forbidden: [], options: {} };\n");
  const config = {
    roots: ["src"],
    lint: { config: "oxlint.json" },
    format: { config: "oxfmt.json" },
    deadcode: { config: "knip.json" },
    duplicates: {},
    architecture: { config: "cruise.cjs" },
  };
  /** @param {Record<string, unknown>} [overrides] - Overrides for the quality config. */
  const configure = (overrides = {}) => {
    write(
      "code-quality.config.mjs",
      `export default ${JSON.stringify({ ...config, ...overrides })};\n`
    );
  };
  configure();
  /** @param {...string} args - Arguments to the executable. */
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf-8" });

  return { cwd, write, configure, run };
};

/** @param {import("node:test").TestContext} context - Fixture cleanup context. */
const typeScriptFixture = (context) => {
  const consumer = fixture(context);
  rmSync(path.join(consumer.cwd, "code-quality.config.mjs"));
  consumer.write("knip.json", '{"entry":"src/*","project":"src/*"}\n');

  return consumer;
};

/** @param {ReturnType<typeof fixture>["write"]} write - Fixture writer. */
const writeAliasCycle = (write) => {
  write("src/a.ts", 'import { b } from "@/b";\n\nexport const a = () => b();\n');
  write("src/b.ts", 'import { a } from "@/a";\n\nexport const b = () => a();\n');
};

/** @param {ReturnType<typeof fixture>["run"]} run - Quality CLI. */
const architectureGate = (run) => {
  const result = run("check", "--json");
  assert.equal(result.stderr, "");
  const report = reportSchema.parse(JSON.parse(result.stdout));

  return report.gates.find(({ name }) => name === "architecture");
};

void test("the complete suite runs all five tools in a source checkout without Git", (context) => {
  const { run } = fixture(context);
  const result = run("check", "--json");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = reportSchema.parse(JSON.parse(result.stdout));
  assert.deepEqual(
    report.gates.map(({ name, status }) => [name, status]),
    ["lint", "format", "deadcode", "duplicates", "architecture"].map((name) => [name, "passed"])
  );
  assert.equal(report.complete, true);
});

void test("setup can run the full suite without a quality configuration", (context) => {
  const { cwd, run, write } = fixture(context);
  rmSync(path.join(cwd, "code-quality.config.mjs"));
  write(".oxlintrc.json", '{"rules":{"no-debugger":"error"}}');
  write(".oxfmtrc.json", '{"printWidth":100}');
  write(".dependency-cruiser.cjs", "module.exports = { forbidden: [], options: {} };\n");
  assert.equal(run("setup", "--apply").status, 0);
  const result = run("check", "--json");
  assert.equal(result.stderr, "");
  const report = reportSchema.parse(JSON.parse(result.stdout));
  assert.deepEqual(
    report.gates.map(({ name }) => name),
    ["lint", "format", "deadcode", "duplicates", "architecture"]
  );
  assert.ok(report.gates.every(({ status }) => status === "passed" || status === "failed"));
});

void test("a missing Dependency Cruiser configuration uses the shared cycle rule", (context) => {
  const { cwd, run, write } = fixture(context);
  rmSync(path.join(cwd, "code-quality.config.mjs"));
  write("src/index.mjs", 'import "./other.mjs";\n');
  write("src/other.mjs", 'import "./index.mjs";\n');
  const result = run("check", "--json");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /no-runtime-cycles/u);
  write(".dependency-cruiser.cjs", "module.exports = { forbidden: [], options: {} };\n");
  const configured = run("check", "--json");
  const report = reportSchema.parse(JSON.parse(configured.stdout));
  assert.equal(report.gates.find(({ name }) => name === "architecture")?.status, "passed");
});

void test("the default architecture preset ignores nested generated output", (context) => {
  const { cwd, run, write } = fixture(context);
  rmSync(path.join(cwd, "code-quality.config.mjs"));
  mkdirSync(path.join(cwd, "src/dist"));
  write("src/dist/one.mjs", 'import "./two.mjs";\n');
  write("src/dist/two.mjs", 'import "./one.mjs";\n');
  const result = run("check", "--json");
  const report = reportSchema.parse(JSON.parse(result.stdout));
  assert.equal(report.gates.find(({ name }) => name === "architecture")?.status, "passed");
});

void test("the shared cycle rule resolves aliases from the root tsconfig", (context) => {
  const { run, write } = typeScriptFixture(context);
  writeAliasCycle(write);
  write("tsconfig.json", '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}\n');

  const gate = architectureGate(run);
  assert.equal(gate?.status, "failed");
  assert.equal(gate.findings?.[0]?.rule, "no-runtime-cycles");
});

void test("the shared cycle rule preserves value imports with verbatimModuleSyntax", (context) => {
  const { run, write } = typeScriptFixture(context);
  write("src/a.ts", 'import { b } from "./b.ts";\n\nexport const a = 1;\n');
  write("src/b.ts", 'import { a } from "./a.ts";\n\nexport const b = 2;\n');
  write("tsconfig.json", '{"compilerOptions":{"verbatimModuleSyntax":true}}\n');

  const gate = architectureGate(run);
  assert.equal(gate?.status, "failed");
  assert.equal(gate.findings?.[0]?.rule, "no-runtime-cycles");
});

void test("a native Dependency Cruiser config keeps its configured TypeScript project", (context) => {
  const { run, write } = typeScriptFixture(context);
  writeAliasCycle(write);
  write("tsconfig.json", "{}\n");
  write("tsconfig.architecture.json", '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}\n');
  write(
    ".dependency-cruiser.cjs",
    `module.exports = {
  forbidden: [{ name: "native-cycle", severity: "error", from: {}, to: { circular: true } }],
  options: { tsConfig: { fileName: "tsconfig.architecture.json" } },
};\n`
  );

  const gate = architectureGate(run);
  assert.equal(gate?.status, "failed");
  assert.equal(gate.findings?.[0]?.rule, "native-cycle");
});

void test("the architecture fallback rejects a symlinked root tsconfig", (context) => {
  const { cwd, run, write } = typeScriptFixture(context);
  write("tsconfig.real.json", "{}\n");
  symlinkSync("tsconfig.real.json", path.join(cwd, "tsconfig.json"));

  const gate = architectureGate(run);
  assert.equal(gate?.status, "blocked");
  assert.match(gate.error ?? "", /Missing or invalid architecture TypeScript configuration/u);
});

void test("the architecture fallback reports errors in an inherited TypeScript config", (context) => {
  const { run, write } = typeScriptFixture(context);
  write("tsconfig.json", '{"extends":"./missing-tsconfig.json"}\n');

  const gate = architectureGate(run);
  assert.equal(gate?.status, "blocked");
  assert.match(gate.error ?? "", /TS5083.*missing-tsconfig\.json/u);
});

void test("an invalid explicit quality configuration fails", (context) => {
  const { run, configure } = fixture(context);
  configure({ lint: {} });
  const result = run("check", "--json");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /"path":\s*\[\s*"lint",\s*"config"/u);
});

void test("a non-matching named area explicitly fails", (context) => {
  const { run, configure } = fixture(context);
  configure({ scopes: { missing: ["src/not-present.mjs"] } });
  const result = run("check", "--scope", "missing");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /src\/not-present\.mjs/u);
});

void test("reports preserve exit status for findings and existing lint allowances", (context) => {
  const { run, write, configure } = fixture(context);
  write("src/index.mjs", `debugger;\n${source}`);
  configure({ lint: { config: "oxlint.json", baseline: "lint-baseline.json" } });
  assert.equal(run("baseline", "create", "lint").status, 0);
  const accepted = run("check", "--json");
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout);
  assert.equal(reportSchema.parse(JSON.parse(accepted.stdout)).gates[0].status, "baseline");
  write("src/index.mjs", `debugger;\ndebugger;\n${source}`);
  assert.equal(run("check").status, 1);

  const regression = run("report", "--json");
  assert.equal(regression.status, 0, regression.stderr);
  const report = reportSchema.parse(JSON.parse(regression.stdout));
  assert.equal(report.ok, false);
  assert.equal(report.gates[0].regressions?.length, 1);
  assert.equal(run("baseline", "prune", "lint").status, 1);
});

void test("fix rejects an unsupported selection before writing any file", (context) => {
  const { cwd, run, write } = fixture(context);
  const needsFormat = source.replace("const weight = first", "const weight=first");
  write("src/index.mjs", needsFormat);
  write("src/unsupported.xyz", "this is not a source file\n");

  const result = run("fix", "--", "src/index.mjs", "src/unsupported.xyz");
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /unsupported\.xyz/u);
  assert.equal(readFileSync(path.join(cwd, "src/index.mjs"), "utf-8"), needsFormat);
});

void test("every configured Oxlint pass is part of the lint gate", (context) => {
  const { run, configure, write } = fixture(context);
  write("oxlint.json", JSON.stringify({ rules: { "no-debugger": "off" } }));
  write("oxlint.extra.json", JSON.stringify({ rules: { "no-debugger": "error" } }));
  write("src/index.mjs", `debugger;\n${source}`);
  configure({
    lint: { passes: [{ config: "oxlint.json" }, { config: "oxlint.extra.json" }] },
  });

  const result = run("check", "--json");
  assert.equal(result.status, 1, result.stderr || result.stdout);
  const report = reportSchema.parse(JSON.parse(result.stdout));
  assert.equal(report.gates[0]?.status, "failed");
  assert.equal(
    report.gates[0]?.findings?.some((finding) => finding.rule.includes("no-debugger")),
    true
  );
});

void test("fix accepts one named scope and still rejects an empty selection", (context) => {
  const { cwd, run, configure, write } = fixture(context);
  const needsFormat = source.replace("const weight = first", "const weight=first");
  write("src/index.mjs", needsFormat);
  configure({ scopes: { edited: ["src/index.mjs"] } });

  const missing = run("fix");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /named scope/u);
  assert.equal(readFileSync(path.join(cwd, "src/index.mjs"), "utf-8"), needsFormat);

  const result = run("fix", "--scope", "edited");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(
    readFileSync(path.join(cwd, "src/index.mjs"), "utf-8").includes("const weight = first"),
    true
  );
});

void test("an unused Knip ignore fails the dead-code gate", (context) => {
  const { run, write } = fixture(context);
  write(
    "knip.json",
    JSON.stringify({
      entry: "src/index.mjs",
      project: "src/**/*.mjs",
      ignore: ["src/index.mjs"],
    })
  );

  const result = run("check", "--json");
  assert.equal(result.status, 1, result.stderr || result.stdout);
  const report = reportSchema.parse(JSON.parse(result.stdout));
  const deadcode = report.gates.find((gate) => gate.name === "deadcode");
  assert.equal(deadcode?.status, "failed");
  assert.equal(
    deadcode?.findings?.some((finding) => finding.rule === "knip/ignore"),
    true
  );
});

void test("a named area fails when all matched files are unsupported", (context) => {
  const { run, configure, write } = fixture(context);
  write("src/input.unsupported", "unrecognized file");
  configure({ scopes: { required: ["src/input.unsupported"] } });
  const result = run("check", "--scope", "required", "--json");
  assert.equal(result.status, 1, result.stderr || result.stdout);
  const report = reportSchema.parse(JSON.parse(result.stdout));
  assert.equal(report.gates.at(-1)?.status, "blocked");
});
