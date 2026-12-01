import path from "node:path";

import type { Config, LintPass } from "./config-types.mjs";
import type { Targets } from "./targets.mjs";

export const lintPassId = (pass: LintPass): string =>
  pass.name ??
  path
    .normalize(pass.config ?? "<default>")
    .split(path.sep)
    .join("/");

export const lintRoots = (config: Config): string[] => [
  ...new Set(config.lint.passes.flatMap((pass) => pass.roots ?? config.roots)),
];

export const lintTypeAware = (config: Pick<Config, "lint">): boolean =>
  config.lint.passes.some((pass) => pass.typeAware === true);

export const selectLintPasses = (
  config: Config,
  targets: Targets,
  covers: (roots: string[], file: string) => boolean
): { id: string; pass: LintPass; files: string[] }[] =>
  config.lint.passes.flatMap((pass) => {
    const roots = pass.roots ?? config.roots;
    const files = targets.full ? roots : targets.lint.filter((file) => covers(roots, file));

    return files.length === 0 ? [] : [{ id: lintPassId(pass), pass, files }];
  });
