# Presets and API reference

Use [configuration](configuration.md) for project wiring, [commands](commands.md) for daily checks, and [baselines](baselines.md) for migration helpers.

## Public exports

| Export | Responsibility |
| --- | --- |
| `/oxlint/core` | Ultracite core |
| `/oxlint/strict` | Complexity/size limits, explicit TypeScript export contracts, traceable module loads, selected Unicorn and SonarJS |
| `/oxlint/modularity` | Function/export budgets, public method limits and shallow-interface checks |
| `/oxlint/anti-slop` | Ultracite's bundled Anti-Slop |
| `/oxlint/react` | Ultracite React rules |
| `/oxlint/playwright` | Native Ultracite Playwright compatibility overrides |
| `/oxfmt` | Ultracite formatting, 100-column width |
| `/jscpd` | Duplicate-detection defaults, 3% total limit |
| `/dependency-cruiser` | Runtime-cycle policy and runtime resolution defaults |
| `/dependency-cruiser/runtime` | Runtime cycles and invalid runtime imports |
| `/dependency-cruiser/create-runtime-config` | Runtime policy bound to an explicit analysis directory |
| `/dependency-cruiser/create-boundary-config` | Declared public module entrypoints and allowed dependencies, including type-only imports |
| `/baseline` | Validated reports and non-increasing diagnostic budgets |
| `/package.json` | Version and export metadata |

The Playwright export is the limited native Ultracite preset, not the complete `eslint-plugin-playwright` rule set. Solid, TanStack, Jest, Vitest and Storybook are not forced on unrelated consumers.

## Dependency Cruiser

Dependency Cruiser is an **optional peer**. Install `dependency-cruiser@18.9.0` only when using that export. Its analyzer requires a supported TypeScript compiler API; projects using TypeScript 7.0 can supply TypeScript 6.0.3 to that tool through pnpm `packageExtensions`, as this repository does for tests.

When enforcing application imports against external tooling, retain dependency edges into `node_modules` with `doNotFollow`; excluding those targets completely would remove the edges that the boundary rule needs.

The opt-in runtime preset adds errors for unresolved imports, installed npm dependencies omitted from the manifest or whose manifest classification is unknown, and runtime imports of `@servrox/code-quality`. Pass the runtime roots to `depcruise` from the consumer and add its own package boundaries and TypeScript aliases there. If the consumer ships runtime code without its devDependencies, it can also add a scoped `npm-dev` rule. Packaged Electron apps can resolve Electron as a devDependency while providing it at runtime, so apply that rule only where the manifest classification reflects deployment.

Dependency Cruiser 18.9.0 checks `package.json` import aliases such as `#foo` against the alias name instead of the mapped npm package. These aliases are excluded only from the declaration rule to avoid rejecting valid imports. The consumer must validate the mapped packages' manifest declarations. Unresolved aliases and aliases importing quality tooling still fail their respective rules.

Runtime-cycle analysis excludes erased type-only imports **before** detecting cycles. Filtering a reported cycle afterwards can miss a runtime cycle when shorter type-only cycles overlap it. Supply the project's actual TypeScript configuration: the graph follows its emit semantics. For native TypeScript type-stripping runtimes, use `verbatimModuleSyntax: true` so unused value imports remain runtime edges.

## Enforce module interfaces and dependency direction

The [architecture guardrails guide](architecture-guardrails.md) shows how to declare domain modules, their exact public entrypoints and allowed dependencies. The new boundary factory checks resolved imports, including erased TypeScript references, so relative paths and configured aliases obey the same policy. It rejects private imports, forbidden module dependencies and unresolved references.

Keep runtime cycles in the existing architecture gate and register the separate source-boundary check as a required quality extension. The guide includes the complete script and config wiring, examples, exact-file facade exceptions and migration considerations. These rules help preserve cohesive modules with deliberate interfaces; they do not prove semantic cohesion or require further file splitting.

Consumers already using the Strict preset receive two additional errors on upgrade: exported TypeScript functions need explicit parameter and return contracts, and computed `require()` / `import()` arguments are rejected. Private helpers retain inference, JavaScript does not require TypeScript annotations, and literal lazy imports remain supported. Intentional dynamic adapters need a documented, narrowly scoped exception.

## Runtime analysis from another directory

The `/dependency-cruiser/runtime` preset uses the working directory when it is loaded. For a different analysis root, use the factory so Dependency Cruiser's `baseDir` and the linked quality-package boundary are generated together. For example, in the repository's `dependency-cruiser.config.mjs`:

```js
import { fileURLToPath } from "node:url";

import createRuntimeConfig from "@servrox/code-quality/dependency-cruiser/create-runtime-config";

export default createRuntimeConfig({
  baseDir: fileURLToPath(new URL("./apps/api/", import.meta.url)),
});
```

From the repository root, run `pnpm exec depcruise --config dependency-cruiser.config.mjs --output-type err-long src`. Here `src` is relative to the generated `options.baseDir`, so it scans `apps/api/src`.

Add project-specific options and boundaries to this config as needed, retaining its generated `baseDir`. Overriding `options.baseDir` on an already-created preset would leave its linked-package matcher relative to the previous directory. Calling the factory without arguments uses the current working directory. Other workspace packages keep their normal symlink resolution.

## Limits and counting

| Metric                                                  | Default |
| ------------------------------------------------------- | ------: |
| Physical file lines, including comments and blank lines |     300 |
| Test/spec file lines                                    |     500 |
| Top-level function declarations/bindings                |       8 |
| Explicit ESM exports                                    |       5 |
| Properties in an inline CommonJS export object          |       5 |
| Public callable members per exported class/object       |       5 |
| Function lines, excluding comments and blank lines      |      50 |
| Cyclomatic / cognitive complexity                       |  8 / 10 |
| Block nesting / nested callbacks                        |   3 / 3 |
| Parameters / statements per function                    |  4 / 20 |
| Classes per file                                        |       1 |

Function counting recognizes declarations with bodies, direct arrow/function bindings, exported declarations, default functions and inline CommonJS export functions, including TypeScript `export =` functions. One direct `as`, `satisfies` or non-null wrapper is supported for bindings and ESM default expressions. Nested callbacks, methods, arbitrary aliases and factory-returned implementations are outside this syntax policy.

The modularity preset requires imports from the module that owns the export. It rejects direct ESM re-exports and local export declarations that merely forward an imported binding. It applies regardless of the file name. Properties in `module.exports` and TypeScript `export =` objects also cannot forward imported bindings; the explicit CommonJS export-object rules still apply. TypeScript casts and optional property access do not exempt forwarded values. Local definitions and their TypeScript namespace aliases may be exported. Use a reviewed exact-file override for an intentional public package entrypoint.

Value, type, default and namespace ESM exports count. Grouped declarations, specifier lists, destructuring and wildcard exports are marked outside explicit consumer-owned entrypoints. CommonJS supports inline export objects and functions in both `module.exports` and TypeScript `export =` forms; spreads, incremental assignments, indirect values and common mutation helpers are marked. Dot and literal bracket spellings of the configured mutation helpers are checked. Arbitrary runtime mutation is not inferred.

These limits are policy choices. Each project must still review cohesion and intentional public API boundaries.

## Deep-module architecture checks

The Modularity preset also rejects exported pass-through functions and narrow boolean action selectors, and limits the public methods on exported classes and objects. These rules give coding agents immediate feedback on interface design. Meaningful adapters, boolean domain data and private implementations remain valid within the documented scopes.

Use `createRuntimeConfig({ modules: [{ name: "orders", root: "src/orders", entrypoints: ["index.ts"] }] })` to prevent outside runtime imports of that module's internals. Declare the actual module roots in each consumer; the factory retains the existing runtime checks. Erased type-only imports are outside this runtime policy.

See [Deep modules](deep-modules.md) for rule examples, intentional public-entrypoint overrides, the existing rules that support this design, and the architectural questions that still need review. The file/function budgets remain unchanged; a smaller file is not evidence of a deeper module.

## TypeScript tool compatibility

The repository source, build, doctor and consumer fixtures use TS7. Two upstream tools still require a tool-local legacy compiler: Dependency Cruiser 18.9.0 needs the TS6 compiler API on stable TS7.0, and SonarJS 4.2.3 declares `typescript >=5 <6.1.0`. Dependency Cruiser's native API support starts at TS7.1, currently beta. The existing pnpm `packageExtensions` supplies TS6 only to Dependency Cruiser; SonarJS installs its own dependency. These do not replace the repository's TS7 compiler. A completely TS6-free dependency tree requires compatible upstream releases or replacement checks that preserve runtime cycles, JSDoc/ambient type imports and the existing SonarJS rules. See [Dependency Cruiser's TS7 support](https://github.com/sverweij/dependency-cruiser/blob/main/doc/faq.md#q-does-dependency-cruiser-work-with-typescript-7-the-native-compiler) and [SonarJS's dependency manifest](https://registry.npmjs.org/eslint-plugin-sonarjs/4.2.3).
