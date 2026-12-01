import { readFileSync } from "node:fs";
import path from "node:path";

import type { LintPass } from "./config-types.mjs";
import { verifyPath } from "./config.mjs";
import { runTool, toolError } from "./process.mjs";

const defaultIgnores = readFileSync(new URL("default.ignore", import.meta.url), "utf-8")
  .trim()
  .split(/\r?\n/u);

const discoveryArgs = (pass: LintPass, roots: string[]): string[] => {
  const args = ["--debug", "files", "--no-error-on-unmatched-pattern"];

  if (pass.config === undefined) {
    args.push(...defaultIgnores.map((pattern) => `--ignore-pattern=${pattern}`));
  } else {
    args.push("--config", pass.config);
  }

  if (pass.ignorePath !== undefined) {
    args.push("--ignore-path", pass.ignorePath);
  }

  if (pass.disableNestedConfig === true) {
    args.push("--disable-nested-config");
  }

  if (pass.threads !== undefined) {
    args.push("--threads", String(pass.threads));
  }

  return [...args, "--", ...roots.map((source) => `./${source}`)];
};

const discoveredPath = (root: string, file: string): string => {
  const relative = path.relative(root, path.resolve(root, file));

  return verifyPath(root, relative, "discovered lint file").split(path.sep).join("/");
};

export const discoverLintFiles = (
  root: string,
  entry: string | undefined,
  pass: LintPass,
  roots: string[]
): string[] => {
  if (roots.length === 0) {
    return [];
  }

  const result = runTool(root, "oxlint", entry, discoveryArgs(pass, roots));

  if (result.status !== 0) {
    throw toolError("Oxlint file discovery", result);
  }

  return [
    ...new Set(
      result.stdout
        .split(/\r?\n/u)
        .filter((file) => file !== "")
        .map((file) => discoveredPath(root, file))
    ),
  ];
};
