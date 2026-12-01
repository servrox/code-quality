import { existsSync, readFileSync, realpathSync } from "node:fs";

import path = require("node:path");

import { z } from "zod";

import boundaryPackageDirectories = require("./boundary-package-directories.cjs");

interface BoundaryModule {
  name: string;
  path: string;
  entrypoints: string[];
}

interface Boundary {
  name: string;
  root: string;
  entrypoints: Set<string>;
}

interface ExportGroup {
  name: string;
  targets: string[];
  legacy: boolean;
}

type PackageManifest = z.infer<typeof manifestSchema>;

const targetSchema: z.ZodType<string[]> = z.lazy(() =>
  z.union([
    z.string().transform((target) => [target]),
    z.null().transform(() => []),
    z.array(targetSchema).transform((groups) => groups.flat()),
    z.record(z.string(), targetSchema).transform((groups) => Object.values(groups).flat()),
  ])
);

const manifestSchema = z.object({
  exports: z
    .union([
      z.null(),
      z.record(z.string(), targetSchema),
      targetSchema.transform((targets) => ({ ".": targets })),
    ])
    .optional(),
  main: z.string().optional(),
  module: z.string().optional(),
  types: z.string().optional(),
  typings: z.string().optional(),
});

const isWithin = (directory: string, filename: string) => {
  const relative = path.relative(directory, filename);

  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const readPackage = (directory: string): PackageManifest | null => {
  const filename = path.join(directory, "package.json");

  if (!existsSync(filename)) {
    return null;
  }

  try {
    return manifestSchema.parse(JSON.parse(readFileSync(filename, "utf-8")));
  } catch (error) {
    throw new Error(`Cannot validate package exports in "${filename}".`, { cause: error });
  }
};

const exportGroups = (manifest: PackageManifest): ExportGroup[] => {
  if (manifest.exports === undefined || manifest.exports === null) {
    const targets = [manifest.main, manifest.module, manifest.types, manifest.typings].flatMap(
      (value) => (value === undefined ? [] : [value])
    );

    return [{ name: "main/module/types/typings", targets, legacy: true }];
  }

  const entries = Object.entries(manifest.exports);

  if (entries.some(([key]) => key.startsWith("."))) {
    if (entries.some(([key]) => !key.startsWith("."))) {
      throw new Error("Package exports cannot mix subpaths and root conditions.");
    }

    return entries.map(([name, targets]) => ({
      name: `exports[${JSON.stringify(name)}]`,
      targets,
      legacy: false,
    }));
  }

  return [{ name: 'exports["."]', targets: Object.values(manifest.exports).flat(), legacy: false }];
};

const normalizeTarget = (target: string, directory: string, legacy: boolean) => {
  if (!target || path.win32.isAbsolute(target) || /[\\\p{Cc}]|(?:^|\/)\.\.(?:\/|$)/u.test(target)) {
    throw new Error(
      `Package target "${target}" must be relative without absolute paths or traversal.`
    );
  }

  if (!legacy && !target.startsWith("./")) {
    throw new Error(`Package export target "${target}" must start with "./".`);
  }

  return path.resolve(directory, target);
};

const canonicalPrefix = (prefix: string) => {
  const fixedDirectory = prefix.endsWith(path.sep) ? prefix : path.dirname(prefix);
  const directory = existsSync(fixedDirectory) ? realpathSync(fixedDirectory) : fixedDirectory;
  const resolved = path.join(directory, path.relative(fixedDirectory, prefix));

  return prefix.endsWith(path.sep) && !resolved.endsWith(path.sep)
    ? `${resolved}${path.sep}`
    : resolved;
};

const classifyTarget = (
  target: string,
  directory: string,
  boundaries: Boundary[],
  legacy: boolean
) => {
  const filename = normalizeTarget(target, directory, legacy);

  if (target.includes("*")) {
    const prefix = canonicalPrefix(filename.slice(0, filename.indexOf("*")));

    if (!isWithin(directory, prefix)) {
      throw new Error(
        `Package wildcard target "${target}" must stay within its package directory.`
      );
    }

    if (
      boundaries.some(
        ({ root }) => root.startsWith(prefix) || prefix.startsWith(`${root}${path.sep}`)
      )
    ) {
      throw new Error(
        `Package target "${target}" overlaps a protected module; use explicit export targets.`
      );
    }

    return { target, filename, owner: undefined };
  }

  const resolved = existsSync(filename) ? realpathSync(filename) : filename;

  if (!isWithin(directory, resolved)) {
    throw new Error(
      `Package target "${target}" must stay within its package directory "${directory}".`
    );
  }

  return {
    target,
    filename: resolved,
    owner: boundaries.find(({ root }) => isWithin(root, resolved)),
  };
};

const validateGroup = (group: ExportGroup, directory: string, boundaries: Boundary[]) => {
  const targets = group.targets.map((target) =>
    classifyTarget(target, directory, boundaries, group.legacy)
  );

  const protectedTarget = targets.find(({ owner }) => owner !== undefined);

  if (!protectedTarget) {
    return;
  }

  for (const target of targets) {
    if (target.owner !== protectedTarget.owner) {
      throw new Error(
        `"${path.join(directory, "package.json")}" ${group.name} target "${target.target}" must belong to the same module as its other variants.`
      );
    }

    if (target.owner?.entrypoints.has(target.filename) !== true) {
      throw new Error(
        `"${path.join(directory, "package.json")}" ${group.name} target "${target.target}" must be listed in module "${target.owner?.name}" entrypoints.`
      );
    }
  }
};

export = function validateBoundaryPackageExports({
  baseDir,
  modules,
}: {
  baseDir: string;
  modules: BoundaryModule[];
}): void {
  const boundaries = modules.map((boundary) => ({
    name: boundary.name,
    root: path.join(baseDir, boundary.path),
    entrypoints: new Set(
      boundary.entrypoints.map((entrypoint) => path.join(baseDir, boundary.path, entrypoint))
    ),
  }));

  const directories = boundaryPackageDirectories(
    baseDir,
    boundaries.map(({ root }) => root)
  );

  for (const directory of directories) {
    const manifest = readPackage(directory);

    for (const group of exportGroups(manifest ?? {})) {
      validateGroup(group, directory, boundaries);
    }
  }
};
