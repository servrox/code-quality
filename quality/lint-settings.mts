import path from "node:path";

import { z } from "zod";

import type { Config, LintPass } from "./config-types.mjs";
import { runTool, toolError } from "./process.mjs";
import type { Targets } from "./targets.mjs";

const nativeSettings = z.object({
  options: z
    .object({
      typeAware: z.boolean().optional(),
      typeCheck: z.boolean().optional(),
    })
    .optional(),
});

export const lintPassId = (pass: LintPass): string =>
  pass.name ??
  path
    .normalize(pass.config ?? "<default>")
    .split(path.sep)
    .join("/");

export const lintRoots = (config: Config): string[] => [
  ...new Set(config.lint.passes.flatMap((pass) => pass.roots ?? config.roots)),
];

export const lintPassTypeAware = (
  root: string,
  entry: string | undefined,
  pass: LintPass
): boolean => {
  // The suite only adds --type-aware for true; false does not override native options.
  if (pass.typeAware === true) {
    return true;
  }

  const args = ["--print-config"];

  if (pass.config !== undefined) {
    args.push("--config", pass.config);
  }

  // Let Oxlint resolve its default config, JSON/JS extends and option precedence.
  const result = runTool(root, "oxlint", entry, args);

  if (result.status !== 0) {
    throw toolError("Oxlint configuration", result);
  }

  const { options } = nativeSettings.parse(JSON.parse(result.stdout));

  if (options?.typeCheck === true && options.typeAware !== true) {
    throw new Error(
      "Oxlint type checking requires type-aware linting. Enable options.typeAware in the native config or typeAware in the lint pass."
    );
  }

  return options?.typeAware === true;
};

export const lintTypeAware = (
  root: string,
  entry: string | undefined,
  config: Pick<Config, "lint">
): boolean => config.lint.passes.some((pass) => lintPassTypeAware(root, entry, pass));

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
