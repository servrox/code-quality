import type { IConfiguration } from "dependency-cruiser" with { "resolution-mode": "import" };

import type { ModuleBoundary } from "./module-boundary-types.cjs";

import path = require("node:path");

import core = require("./core.cjs");

import createModuleBoundaryRules = require("./module-boundaries.cjs");

type RuntimeConfig = IConfiguration & {
  forbidden: NonNullable<IConfiguration["forbidden"]>;
  options: typeof core.options & { baseDir: string };
};

const qualityPackagePaths = (baseDir: string) => {
  const paths = ["(^|/)node_modules/@servrox/code-quality(/|$)"];

  const linkedRoot = path
    .relative(baseDir, path.resolve(__dirname, ".."))
    .replaceAll(path.sep, "/");

  if (linkedRoot !== "") {
    const escapedRoot = linkedRoot.replaceAll(/[.*+?^$(){}|[\]\\]/gu, "\\$&");

    paths.push(`^${escapedRoot}(/|$)`);
  }

  return paths;
};

export = function createRuntimeConfig({
  baseDir = process.cwd(),
  modules = [],
}: {
  baseDir?: string;
  modules?: readonly ModuleBoundary[];
} = {}): RuntimeConfig {
  const resolvedBaseDir = path.resolve(baseDir);

  return {
    options: { ...core.options, baseDir: resolvedBaseDir },
    forbidden: [
      ...core.forbidden,
      {
        name: "no-unresolved-runtime-imports",
        severity: "error",
        from: {},
        to: { couldNotResolve: true },
      },
      {
        name: "no-undeclared-runtime-imports",
        severity: "error",
        from: {},
        to: {
          dependencyTypes: ["npm-no-pkg", "npm-unknown"],
          // Dependency Cruiser checks the #alias rather than its mapped package in the manifest.
          dependencyTypesNot: ["aliased-subpath-import"],
        },
      },
      {
        name: "no-runtime-to-quality-tooling",
        severity: "error",
        from: {},
        to: { path: qualityPackagePaths(resolvedBaseDir) },
      },
      ...createModuleBoundaryRules(modules, resolvedBaseDir),
    ],
  };
};
