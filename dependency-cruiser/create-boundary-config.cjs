const parseBoundarySettings = require("./boundary-options.cjs");
const validateBoundaryPackageExports = require("./boundary-package-exports.cjs");
const core = require("./core.cjs");

/** @typedef {{ name: string; path: string; entrypoints: string[]; dependsOn?: string[] }} BoundaryModule */

/** @param {string} value - Literal path to use in a Dependency Cruiser regular expression. */
const escapePath = (value) => value.replaceAll(/[.*+?^$(){}|[\]\\]/gu, "\\$&");

/** @param {BoundaryModule} boundary - One declared module. */
const rootPattern = (boundary) => `^${escapePath(boundary.path)}(?:/|$)`;

/** @param {BoundaryModule} boundary - Module whose implementation is private. */
const privateImportsRule = (boundary) => ({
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

/** @param {BoundaryModule} boundary - Origin module. @param {BoundaryModule[]} modules - Declared modules. */
const directionRules = (boundary, modules) => {
  const { dependsOn } = boundary;

  if (dependsOn === undefined) {
    return [];
  }

  const targets = modules
    .filter((target) => target.name !== boundary.name && !dependsOn.includes(target.name))
    .map(rootPattern);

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

/**
 * @param {{ baseDir?: string; modules: BoundaryModule[] }} settings - Explicit source boundaries.
 * Dependency Cruiser scan roots must be relative to baseDir, including when cwd differs.
 */
module.exports = function createBoundaryConfig(settings) {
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
