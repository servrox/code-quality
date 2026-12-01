import path from "node:path";

/** @typedef {import("./config.mjs").Config} Config */
/** @typedef {import("./config.mjs").LintPass} LintPass */
/** @typedef {import("./targets.mjs").Targets} Targets */

/** @param {LintPass} pass - One configured lint pass. */
export const lintPassId = (pass) =>
  pass.name ??
  path
    .normalize(pass.config ?? "<default>")
    .split(path.sep)
    .join("/");

/** @param {Config} config - Quality configuration. */
export const lintRoots = (config) => [
  ...new Set(config.lint.passes.flatMap((pass) => pass.roots ?? config.roots)),
];

/** @param {Config} config - Quality configuration. */
export const lintTypeAware = (config) => config.lint.passes.some((pass) => pass.typeAware === true);

/** @param {Config} config - Quality configuration. @param {Targets} targets - Selected source files. @param {(roots: string[], file: string) => boolean} covers - Repository-relative containment. */
export const selectLintPasses = (config, targets, covers) =>
  config.lint.passes.flatMap((pass) => {
    const roots = pass.roots ?? config.roots;
    const files = targets.full ? roots : targets.lint.filter((file) => covers(roots, file));

    return files.length === 0 ? [] : [{ id: lintPassId(pass), pass, files }];
  });
