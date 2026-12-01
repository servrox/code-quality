import { readFileSync } from "node:fs";
import path from "node:path";

import pkg from "../package.json" with { type: "json" };
import { installedTool, runTool, toolError } from "./process.mjs";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./config.mjs").LintPass} LintPass */

const defaultIgnores = readFileSync(new URL("default.ignore", import.meta.url), "utf-8")
  .trim()
  .split(/\r?\n/u);

/** @param {LintPass} pass - Effective lint pass. @param {string[]} roots - Effective source roots. */
const discoveryArgs = (pass, roots) => {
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

/** @param {string} root - Consumer root. @param {Config} config - Effective quality settings. */
export const typeScriptFiles = (root, config) => {
  const entry = installedTool("oxlint", pkg.peerDependencies.oxlint);
  const passes = config.lint.passes.filter((pass) => pass.typeAware === true);

  const files = passes.flatMap((pass) => {
    const args = discoveryArgs(pass, pass.roots ?? config.roots);
    const result = runTool(root, "oxlint", entry, args);

    if (result.status !== 0) {
      throw toolError("Oxlint file discovery", result);
    }

    return result.stdout.split(/\r?\n/u).filter((file) => /\.(?:ts|tsx|mts|cts)$/u.test(file));
  });

  return [
    ...new Set(
      files.map((file) => path.relative(root, path.resolve(root, file)).split(path.sep).join("/"))
    ),
  ];
};
