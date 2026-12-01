import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

export const provider = fileURLToPath(new URL("../", import.meta.url));

const finding = z.object({ rule: z.string(), message: z.string(), value: z.number() });
const report = z.object({
  ok: z.boolean(),
  gates: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      checked: z.number().optional(),
      error: z.string().optional(),
      findings: z.array(finding).optional(),
      regressions: z.array(finding).optional(),
      passes: z
        .array(z.object({ id: z.string(), checked: z.number(), findings: z.array(finding) }))
        .optional(),
    })
  ),
});

/** @param {string} stdout - JSON suite output. */
export const lintGate = (stdout) => {
  const gate = report.parse(JSON.parse(stdout)).gates.find(({ name }) => name === "lint");
  assert.ok(gate, stdout);
  return gate;
};

/** @param {import("node:test").TestContext} context - Fixture cleanup. */
export const fixture = (context) => {
  const root = mkdtempSync(path.join(tmpdir(), "quality-lint-passes-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });
  /** @param {string} file - Relative fixture path. @param {string} content - File contents. */
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  /** @param {string} file - Relative fixture path. @param {unknown} content - JSON contents. */
  const json = (file, content) => {
    write(file, `${JSON.stringify(content)}\n`);
  };
  /** @param {string} file - Relative fixture path. */
  const read = (file) => readFileSync(path.join(root, file), "utf-8");
  json("package.json", { name: "lint-passes-test", private: true, type: "module" });
  write("src/index.mjs", "export const value = 1;\n");
  json("lint.json", { rules: { "no-debugger": "error" } });
  json("extra.json", { rules: { "no-debugger": "error" } });
  json("fmt.json", {});
  json("knip.json", { entry: "src/index.mjs", project: "src/**/*.mjs" });
  write("cruise.cjs", "module.exports = { forbidden: [], options: {} };\n");
  /** @param {Record<string, unknown>} [overrides] - Explicit quality settings. */
  const configure = (overrides = {}) => {
    write(
      "code-quality.config.mjs",
      `export default ${JSON.stringify({
        roots: ["src"],
        lint: { config: "lint.json", baseline: "baseline.json" },
        format: { config: "fmt.json" },
        deadcode: { config: "knip.json" },
        duplicates: {},
        architecture: { config: "cruise.cjs" },
        scopes: { selected: ["src/index.mjs"] },
        ...overrides,
      })};\n`
    );
  };
  /** @param {string[]} args - CLI arguments. @param {string} [installation] - Provider root. */
  const run = (args, installation = provider) => {
    const result = spawnSync(
      process.execPath,
      [path.join(installation, "quality/cli.mjs"), ...args],
      {
        cwd: root,
        encoding: "utf-8",
        timeout: 15_000,
      }
    );
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  };
  configure();
  return { root, write, json, read, configure, run };
};
