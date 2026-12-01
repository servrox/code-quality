import { realpathSync, statSync } from "node:fs";

import path = require("node:path");

import { z } from "zod";

const isLiteralPath = (value: string) =>
  value.trim() === value &&
  !/[\p{Cc}\\:*?[\]{}!]/u.test(value) &&
  !/[+@]\(/u.test(value) &&
  value.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");

const hasUniqueValues = (values: string[]) => new Set(values).size === values.length;

const moduleName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/u, "Use a safe module name.");

const literalPath = z
  .string()
  .refine(isLiteralPath, "Use a relative POSIX literal path without globs or dot segments.");

const moduleSchema = z.strictObject({
  name: moduleName,
  path: literalPath,
  entrypoints: z.array(literalPath).refine(hasUniqueValues, "Entrypoints must be unique."),
  dependsOn: z
    .array(moduleName)
    .refine(hasUniqueValues, "Dependency names must be unique.")
    .optional(),
});

const rootsAreSeparate = (
  modules: {
    path: string;
  }[]
) =>
  modules.every((left, index) =>
    modules
      .slice(index + 1)
      .every(
        (right) =>
          left.path !== right.path &&
          !left.path.startsWith(`${right.path}/`) &&
          !right.path.startsWith(`${left.path}/`)
      )
  );

const settingsSchema = z.strictObject({
  baseDir: z
    .string()
    .refine(
      (value) => value.trim().length > 0 && !/\p{Cc}/u.test(value),
      "baseDir must be a nonempty directory path without control characters."
    )
    .optional(),
  modules: z
    .array(moduleSchema)
    .min(1, "Declare at least one module boundary.")
    .refine(
      (modules) => hasUniqueValues(modules.map(({ name }) => name)),
      "Module names must be unique."
    )
    .refine(rootsAreSeparate, "Module roots must not duplicate or overlap.")
    .refine((modules) => {
      const names = new Set(modules.map(({ name }) => name));

      return modules.every(({ dependsOn = [] }) => dependsOn.every((name) => names.has(name)));
    }, "dependsOn must only name declared modules."),
});

const assertModuleDirectory = (baseDir: string, root: string) => {
  const directory = path.join(baseDir, root);

  if (statSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new Error(`Module root "${root}" must be an existing directory.`);
  }

  if (realpathSync(directory) !== directory) {
    throw new Error(
      `Module root "${root}" contains a symlink; declare its real path relative to baseDir.`
    );
  }
};

interface ParsedBoundarySettings {
  baseDir: string;
  modules: z.output<typeof moduleSchema>[];
}

export = function parseBoundarySettings(
  settings: z.input<typeof settingsSchema>
): ParsedBoundarySettings {
  const parsed = settingsSchema.parse(settings);
  const baseDir = realpathSync(path.resolve(parsed.baseDir ?? process.cwd()));

  for (const boundary of parsed.modules) {
    assertModuleDirectory(baseDir, boundary.path);
  }

  return { baseDir, modules: parsed.modules };
};
