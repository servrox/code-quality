import type { IConfiguration, IForbiddenRuleType } from "dependency-cruiser" with {
  "resolution-mode": "import",
};

import parseBoundarySettings = require("./boundary-options.cjs");

import validateBoundaryPackageExports = require("./boundary-package-exports.cjs");

import core = require("./core.cjs");

type BoundaryConfig = IConfiguration & {
  forbidden: NonNullable<IConfiguration["forbidden"]>;
  options: typeof core.options & { baseDir: string; tsPreCompilationDeps: true };
};

interface BoundaryModule {
  name: string;
  path: string;
  entrypoints: string[];
  dependsOn?: string[];
}

const escapePath = (value: string) => value.replaceAll(/[.*+?^$(){}|[\]\\]/gu, "\\$&");

const rootPattern = (boundary: BoundaryModule) => `^${escapePath(boundary.path)}(?:/|$)`;

const privateImportsRule = (boundary: BoundaryModule): IForbiddenRuleType => ({
  name: `no-private-imports-${boundary.name}`,
  severity: "error",
  comment: `Import ${boundary.name} through its declared public entrypoints.`,
  from: { pathNot: rootPattern(boundary) },
  to: {
    path: rootPattern(boundary),
    ...(boundary.entrypoints.length > 0 && {
      pathNot: boundary.entrypoints.map(
        (entrypoint) => `^${escapePath(`${boundary.path}/${entrypoint}`)}$`
      ),
    }),
  },
});

const directionRules = (
  boundary: BoundaryModule,
  modules: BoundaryModule[]
): IForbiddenRuleType[] => {
  const { dependsOn } = boundary;

  if (dependsOn === undefined) {
    return [];
  }

  const targets = modules.flatMap((target) =>
    target.name !== boundary.name && !dependsOn.includes(target.name) ? [rootPattern(target)] : []
  );

  return targets.length === 0
    ? []
    : [
        {
          name: `no-disallowed-dependencies-${boundary.name}`,
          severity: "error",
          comment: `${boundary.name} may only depend on its declared module dependencies.`,
          from: { path: rootPattern(boundary) },
          to: { path: targets },
        },
      ];
};

export = function createBoundaryConfig(settings: {
  baseDir?: string;
  modules: BoundaryModule[];
}): BoundaryConfig {
  const { baseDir, modules } = parseBoundarySettings(settings);
  validateBoundaryPackageExports({ baseDir, modules });
  const options = structuredClone(core.options);

  return {
    // Keep source boundaries separate from runtime cycles: type edges can hide a runtime cycle.
    options: {
      ...options,
      baseDir,
      tsPreCompilationDeps: true,
      detectJSDocImports: true,
      detectImportsInAmbientModules: true,
      enhancedResolveOptions: {
        ...options.enhancedResolveOptions,
        // Declaration-only packages can expose a types condition without a runtime export.
        conditionNames: [...options.enhancedResolveOptions.conditionNames, "types"],
      },
    },
    forbidden: [
      {
        name: "no-unresolved-boundary-imports",
        severity: "error",
        comment: "Resolve source imports before evaluating their module boundaries.",
        from: {},
        to: { couldNotResolve: true },
      },
      ...modules.flatMap((boundary) => [
        privateImportsRule(boundary),
        ...directionRules(boundary, modules),
      ]),
    ],
  };
};
