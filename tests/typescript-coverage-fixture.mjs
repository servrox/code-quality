import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { typeAwareCoverage } from "../quality/typescript-coverage.mjs";

/** @param {import("node:test").TestContext} context - Cleanup context. @param {Record<string, string | Record<string, unknown>>} files - Consumer files. */
export const coverageFixture = (context, files) => {
  const root = mkdtempSync(path.join(tmpdir(), "quality-tsconfig-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });

  /** @param {string} file - Relative filename. @param {string | Record<string, unknown>} contents - File contents. */
  const write = (file, contents) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof contents === "string" ? contents : JSON.stringify(contents));
  };

  for (const [file, contents] of Object.entries(files)) {
    write(file, contents);
  }

  /** @param {{ roots?: string[], passes?: import("../quality/config.mjs").LintPass[] }} settings - Lint selections. */
  const coverage = (settings = {}) =>
    typeAwareCoverage(root, {
      roots: settings.roots ?? ["src"],
      lint: { passes: settings.passes ?? [{ typeAware: true }] },
    });

  return { root, write, coverage };
};
