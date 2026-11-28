import { globSync, lstatSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

// oxlint-disable-next-line eslint/require-unicode-regexp -- Use the same flags as Dependency Cruiser when interpreting its scope.
const pattern = z.string().transform((value) => new RegExp(value));

const filter = z.object({ path: pattern.optional() });

export const coverageSchema = z.object({
  environment: z.object({
    issues: z.array(z.object({ name: z.string(), description: z.string() })).default([]),
    extensionsFound: z.array(z.object({ extension: z.string(), available: z.boolean() })),
  }),
  optionsUsed: z.object({
    baseDir: z.string(),
    exclude: filter.optional(),
    doNotFollow: filter.optional(),
    includeOnly: pattern.optional(),
  }),
});

const typeScriptExtension = /(?:\.d)?\.(?:ts|tsx|mts|cts)$/u;

/** @param {string} file - File or directory relative to the analyzer base. */
const posixPath = (file) => file.split(path.sep).join("/");

/** @param {RegExp[]} excludes - Effective Dependency Cruiser exclusions. @param {string} file - Relative file. */
const excluded = (excludes, file) =>
  file.split("/").some((_, index, segments) => {
    const parent = segments.slice(0, index + 1).join("/");

    return excludes.some((expression) => expression.test(parent));
  });

/** @param {string} baseDir - Analyzer base. @param {string} source - Repository scan root or file. @param {RegExp[]} excludes - Effective exclusions. */
const sourceFiles = (baseDir, source, excludes) => {
  const location = path.resolve(baseDir, source);
  const stat = lstatSync(location, { throwIfNoEntry: false });

  if (stat?.isFile() === true) {
    return [posixPath(source)];
  }

  if (stat?.isDirectory() !== true) {
    return [];
  }

  return globSync("**/*.{ts,tsx,mts,cts}", {
    cwd: location,
    withFileTypes: true,
    exclude: (entry) =>
      entry.isSymbolicLink() ||
      excluded(
        excludes,
        posixPath(path.relative(baseDir, path.join(entry.parentPath, entry.name)))
      ),
  })
    .filter((entry) => entry.isFile())
    .map((entry) => posixPath(path.relative(baseDir, path.join(entry.parentPath, entry.name))));
};

/** @param {z.infer<typeof coverageSchema>} coverage - Native analyzer coverage. @param {string[]} sources - Selected repository roots. */
export const verifyArchitectureCoverage = ({ environment, optionsUsed }, sources) => {
  if (environment.issues.length > 0) {
    throw new Error(environment.issues.map(({ description }) => description).join("\n"));
  }

  const unavailable = new Set(
    environment.extensionsFound
      .filter(({ extension, available }) => !available && typeScriptExtension.test(extension))
      .map(({ extension }) => extension)
  );

  if (unavailable.size === 0) {
    return;
  }

  const { baseDir, exclude, doNotFollow, includeOnly } = optionsUsed;

  const excludes = [exclude?.path, doNotFollow?.path].filter(
    (expression) => expression !== undefined
  );

  const missed = sources
    .flatMap((source) => sourceFiles(baseDir, source, excludes))
    .find((file) => {
      const extension = typeScriptExtension.exec(file)?.[0];

      return (
        extension !== undefined && unavailable.has(extension) && (includeOnly?.test(file) ?? true)
      );
    });

  if (missed !== undefined) {
    throw new Error(
      `Dependency Cruiser cannot analyze ${missed}. Install a supported TypeScript compiler for the architecture gate.`
    );
  }
};
