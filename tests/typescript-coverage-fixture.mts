import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

import type { LintPass } from "../quality/config-types.mjs";
import { typeAwareCoverage } from "../quality/typescript-coverage.mjs";

export const coverageFixture = (
  context: TestContext,
  files: Record<string, string | Record<string, unknown>>
) => {
  const root = mkdtempSync(path.join(tmpdir(), "quality-tsconfig-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });

  const write = (file: string, contents: string | Record<string, unknown>) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof contents === "string" ? contents : JSON.stringify(contents));
  };

  for (const [file, contents] of Object.entries(files)) {
    write(file, contents);
  }

  const coverage = (
    settings: {
      roots?: string[];
      passes?: LintPass[];
    } = {}
  ) =>
    typeAwareCoverage(root, {
      roots: settings.roots ?? ["src"],
      lint: { passes: settings.passes ?? [{ typeAware: true }] },
    });

  return { root, write, coverage };
};
