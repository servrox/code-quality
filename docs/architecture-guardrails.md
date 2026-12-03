# Enforce architecture while building features

The [improve-codebase-architecture skill](https://github.com/mattpocock/skills/blob/main/skills/engineering/improve-codebase-architecture/SKILL.md) looks for opportunities to hide meaningful behavior behind smaller, stable interfaces. This package enforces the mechanical parts of that goal during development. Its checks complement the skill's contextual review of cohesion, locality and useful abstractions.

## What the package enforces

| Check | Where it runs | Result |
| --- | --- | --- |
| `typescript/explicit-module-boundary-types` | Strict preset, TypeScript files | Exported functions and methods declare their parameter and return contracts; private implementation helpers retain inference. |
| `import/no-dynamic-require`, with ESM checking | Strict preset | Direct `require()` and `import()` arguments use literal strings or static template literals so the import graph can be inspected. |
| `no-private-imports-<name>` | Configured boundary graph | Outside consumers can import a module only through its declared public entrypoints. |
| `no-disallowed-dependencies-<name>` | Configured boundary graph | A module with `dependsOn` can depend only on the listed other declared modules. |
| `no-unresolved-boundary-imports` | Configured boundary graph | Unresolved imports fail instead of silently avoiding the module policy. |
| Package export consistency | Boundary configuration validation | All published variants of one package entrypoint belong to the same declared module and its explicit public interface. |

The existing rules still handle complexity, file and export budgets, runtime cycles, dead code and duplication. Mutable ESM exports, consistent type imports and several other import checks already come from the Core preset; they are not new coverage.

The Strict additions apply when an existing consumer upgrades and already extends `@servrox/code-quality/oxlint/strict`. The boundary graph requires a consumer-owned declaration of its modules. Installing or updating the package cannot infer those architectural decisions.

## Declare public module interfaces

Create `.dependency-boundaries.cjs` at the repository root:

```js
const createBoundaryConfig = require("@servrox/code-quality/dependency-cruiser/create-boundary-config");

const shared = createBoundaryConfig({
  modules: [
    {
      name: "orders",
      path: "src/orders",
      entrypoints: ["api.ts"],
      dependsOn: [],
    },
    {
      name: "checkout",
      path: "src/checkout",
      entrypoints: ["api.ts"],
      dependsOn: ["orders"],
    },
  ],
});

module.exports = {
  ...shared,
  options: {
    ...shared.options,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
```

Use real domain names and the repository's actual TypeScript config. Public entrypoints are exact files relative to the module directory. A module can have multiple intentional entrypoints. It can freely import its own implementation files; files outside it can access only its public entrypoints.

With this configuration:

| Import | Result |
| --- | --- |
| `src/checkout/api.ts` → `src/orders/api.ts` | Allowed |
| `src/checkout/api.ts` → `src/orders/internal.ts` | Rejected: private module implementation |
| `src/orders/api.ts` → `src/orders/internal.ts` | Allowed: same module |
| `src/orders/api.ts` → `src/checkout/api.ts` | Rejected: dependency direction |
| `src/checkout/api.ts` → type from `src/orders/internal.ts` | Rejected: type-only imports obey the same boundary |
| `src/orders-extra/api.ts` → `src/orders/internal.ts` | Rejected: a similarly named directory is still outside the module |

These checks use resolved graph paths, so configured TypeScript aliases are subject to the same policy as relative imports. Literal dynamic imports, CommonJS requires, reexports, JSDoc import types and imports inside ambient declarations participate too. A test outside the module must also use the public interface. Colocated tests inside the module retain access to its internals. An empty `entrypoints` array makes a module wholly private.

An omitted `dependsOn` imposes no dependency-direction constraint. An empty array forbids dependencies on every other declared module. These lists govern **declared modules**; they do not restrict npm packages or unregistered local directories. Declare all the modules whose direction matters and use additional native Dependency Cruiser rules for external adapters, tooling, deployment dependencies or other project-specific constraints.

The factory rejects malformed options, duplicate names, unknown dependency names, overlapping module roots, absolute paths, traversal and glob patterns. Declared roots must exist as directories: a renamed or misspelled module cannot silently disable its policy. Use POSIX repository-relative directory paths and exact entrypoint file paths. Regex punctuation in literal names is escaped. `baseDir` defaults to the working directory and is canonicalized; supply an explicit analysis root when invoking from somewhere else, and pass scan paths relative to that root. Declare the real module directory rather than a symlinked root or a path containing symlinked directory segments. Workspace-package imports may still resolve through their normal installation symlinks.

### Keep package export variants consistent

Dependency Cruiser uses one condition set for a graph, rather than reproducing the separate `import`, `require` and TypeScript resolution modes of every edge. The source graph includes the `types` condition so declaration-only packages resolve. To prevent that view from hiding a private target in a different export variant, the factory checks package manifests at each declared root, its nested packages, and its ancestors up to `baseDir`. Installed dependencies in `node_modules` and Git metadata are excluded from nested-package discovery.

For a package entrypoint touching a declared module, every conditional or fallback target must belong to that same module and be listed in its `entrypoints`. For example, if a package exports `api.mjs`, `api.cjs` and `api.d.ts` for different conditions, declare all three as public. Publishing `private.cjs` through the `require` condition while declaring only `api.mjs` fails configuration, even if the analyzer would select the ESM target. Similarly, runtime and declaration variants cannot belong to different declared modules or move outside the declared module. For workspace packages, declare a root containing all published variants.

Use explicit package export targets for protected modules. Wildcard export targets that can overlap a protected module are rejected. Unrelated package subpaths outside the declared modules are not constrained. Legacy explicit `main`, `module`, `types` and `typings` fields receive the same public-interface check when there is no `exports` map or the root field is `null`. These fields must name exact files; implicit extension or directory resolution should be made explicit. A `null` target inside an exports map remains a blocked target.

This validates module ownership and visibility across published variants; it does not implement Node or TypeScript's complete per-edge resolution algorithm. Conditional `package.json` import aliases, browser remapping and custom bundler rewrites still need consumer-specific resolver configuration and checks. Keep those mappings aligned with the declared modules, and run platform-specific checks for the environments the project ships.

## Make the check mandatory

Keep the existing runtime-cycle architecture configuration. Add a root script:

```json
{
  "scripts": {
    "quality:boundaries": "depcruise --config .dependency-boundaries.cjs --output-type err-long src"
  }
}
```

Add that script to the existing `code-quality.config.mjs`:

Prefer one Oxlint config extending Core, Strict, Modularity and Anti-Slop in that order. When Core and the architecture policies need separate configs, register both passes and apply `coreCompatibility` from `@servrox/code-quality/oxlint/anti-slop` after Core in `oxlint.config.ts`. Anti-Slop's overrides in another pass cannot disable conflicting Core rules. The policy config still extends Strict, Modularity and Anti-Slop. See the [complete split-pass wiring](configuration.md#multiple-lint-passes).

In this example the Core pass enables type-aware checks; the policy pass runs the architecture rules. Keep intentional facade exceptions in the pass that enables each corresponding rule.

```js
export default {
  roots: ["src", "test"],
  lint: {
    passes: [
      { config: "oxlint.config.ts", typeAware: true },
      { config: "oxlint.policy.config.mjs" },
    ],
  },
  format: { config: "oxfmt.config.ts" },
  deadcode: { config: "knip.config.ts" },
  duplicates: {},
  architecture: { config: ".dependency-cruiser.cjs", roots: ["src"] },
  extensions: ["quality:boundaries"],
};
```

Merge these entries into the existing scripts, configs and extension list. Use the real source and test roots in both the script and the quality config. The scan must include callers outside the declared modules, including separate test directories if they should obey public-interface restrictions. For example, scan `src test` when both exist.

A single config extending every applicable preset can retain the original `lint: { config: "oxlint.config.ts", typeAware: true }` form. Multiple passes are useful when the configurations intentionally differ; every declared pass participates in check, report and scoped fixes. The source-boundary extension still runs as part of the full suite.

`pnpm run quality:check` runs the boundary script and fails when it fails. The JSON report records it as `extension:quality:boundaries`, with the native diagnostics. This extension uses a zero-findings gate; the suite's architecture baseline does not suppress it. `quality:check:changed` checks only lint and format, so retain the full check in required CI and run it before handing over a feature.

### Why there are two graphs

Runtime-cycle analysis removes erased TypeScript imports before detecting cycles. Otherwise shorter type-only cycles can obscure a real runtime cycle. Module privacy applies to source dependencies, including erased types, so the new boundary graph uses `tsPreCompilationDeps: true` and intentionally contains no cycle rule.

Run both checks. Do not replace the runtime configuration with the boundary configuration or combine both rule lists into one graph. Preserve the factories' traversal settings; `doNotFollow` keeps dependency edges while avoiding traversal into dependencies. An `exclude` or `includeOnly` that removes relevant callers or targets can create a coverage gap.

The preferred setup is `createRuntimeConfig({ baseDir })` for runtime safety and `createBoundaryConfig({ baseDir, modules })` for source privacy and dependency direction. Declare module ownership once in the boundary configuration. If the installed runtime factory also accepts `modules`, that is a deliberate runtime-only alternative; it does not replace source privacy. Its declarations use `root` rather than `path`, require at least one entrypoint, and do not provide `dependsOn` or cross-variant package validation. Copying one factory's declarations into the other is not supported.

## Stable exported contracts

```ts
// Rejected: changing the implementation silently changes the exported return contract.
export const total = (amount: number) => ({ amount });

// Accepted: the public contract is an explicit design decision.
type Total = { amount: number };
export const total = (amount: number): Total => ({ amount });
```

The rule is scoped to `.ts`, `.tsx`, `.mts` and `.cts`, so it does not require TypeScript syntax in JavaScript. Typed function variables and contextually typed implementations remain supported by the native rule, as do its allowances for const-asserted arrow results and higher-order functions returning typed functions. Explicit `any` arguments are rejected. Private inference means helpers that are not exported from their source file: an export from `orders/internal.ts` still needs its contract even when the graph hides that file from outside the domain module. Raw `module.exports` assignments and APIs produced indirectly by factories are outside the native export-contract check; keep their declarations and consumer type tests explicit. Use the Core preset as well to retain the broader `no-explicit-any` and type-safety policy. Existing exported functions may require annotations during adoption; an annotation documents a contract, but it does not prove that the contract is well designed.

## Traceable imports and deliberate adapters

```ts
// Accepted: lazy loading still works with a visible dependency.
const loadOrders = () => import("./orders/api.ts");

// Rejected: static analysis cannot determine the dependency.
const loadModule = (name: string) => import(name);
```

Intentional plugin loaders or configuration adapters can use an exact-file or single-line exception with a reason. Prefer a finite map of literal imports when the supported modules are known. The native rule checks syntax: it can also flag a locally shadowed function named `require`, or a string wrapped in a TypeScript assertion. Use a literal module argument or scope a justified exception. It does not prove arbitrary runtime loaders safe, and it does not discover generated or computed dependencies.

## Intentional public entrypoints

A small public interface can be an implementation file or a deliberate facade. The boundary factory does not require barrels, reexports or extra pass-through wrappers. Public package entrypoints should also match the package's declared `exports`.

If an intentional facade needs reexports, add an **exact-file** lint override for the public entrypoint:

```ts
// Add this override to the existing Oxlint configuration.
const entrypointOverride = {
  files: ["src/orders/api.ts"],
  rules: {
    "oxc/no-barrel-file": "off",
    "unicorn-js/no-useless-re-export": "off",
  },
};
```

When the installed Modularity preset also provides the deep-module rules, add both `"modularity/no-reexports": "off"` and `"modularity/no-pass-through-exports": "off"` to that same exact-file override. The second exception permits an intentional stable forwarding function; the first permits a forwarded binding. Do not add unknown plugin rules to versions that do not provide them.

Keep the ordinary function, export and public-method budgets. If a specific package entrypoint needs more exports, retain `functionRestrictions` from `@servrox/code-quality/oxlint/modularity` as that file's `eslint-js/no-restricted-syntax` options and explicitly disable `modularity/max-exports` for that file:

```ts
import { functionRestrictions } from "@servrox/code-quality/oxlint/modularity";

// Add to the overrides of a configuration that extends Modularity.
const exportBudgetException = {
  files: ["src/orders/api.ts"],
  rules: {
    "eslint-js/no-restricted-syntax": ["error", ...functionRestrictions],
    "modularity/max-exports": "off",
    "modularity/no-reexports": "off",
  },
};
```

The inherited `modularity/max-top-level-functions` rule remains enabled. Add `"modularity/no-uncountable-exports": "off"` only if that exact entrypoint deliberately needs broader CommonJS export syntax. For earlier releases without these plugin rules, use that release's documented override contract. Avoid broad `**/index.ts` exceptions: naming a file `index.ts` does not establish a public interface. The graph continues to reject private imports even where a deliberate entrypoint has a lint exception.

## What still needs architecture review

- Whether a module hides useful complexity or merely forwards calls.
- Whether concepts and responsibilities belong together, and whether splitting a file would spread complexity across callers.
- Whether an abstraction earns its interface and whether an adapter reflects a real alternative.
- Whether tests protect observable behavior through the right seam.
- Which module dependencies are justified by the product and its domain model.

Do not satisfy a numeric rule by introducing shallow wrappers, generic helper folders or unnecessary indirection. Review cohesion first and use a documented, narrow exception when a genuine module needs a different local limit. The architecture skill remains useful for decisions that static rules cannot establish.
