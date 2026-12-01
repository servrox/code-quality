# Enforceable rules for deep modules

John Ousterhout's deep-module principle and Matt Pocock's architecture skills favor an interface that saves callers from understanding implementation details. This package enforces concrete symptoms of a weak interface. It cannot determine whether a module owns the right domain concept or hides enough useful behavior.

## Rules enabled by the Modularity preset

| Rule | Blocking behavior | Purpose |
| --- | --- | --- |
| `modularity/no-pass-through-exports` | Exported synchronous functions that return an imported function call with exactly the same arguments | Avoid an additional interface that only repeats another module's interface. |
| `modularity/no-boolean-selector` | An explicitly boolean/defaulted boolean parameter used only to select between two actions in a whole-function decision | Make the operation clear at the call site and keep orchestration decisions with their owner. |
| `modularity/max-public-methods` | More than five statically visible public callable members on an exported class or object | Keep one exported object or class from concealing a large method interface behind the export-count limit. |
| `modularity/no-reexports` | Forwarded imported bindings, including immutable local aliases | Keep routine imports close to their owner; intentional public entrypoints have explicit exceptions. |

All three new rules run in the existing lint pass, including focused checks of changed files. They require no new dependency or TypeScript type-checker service. `max-public-methods` accepts `{ max: 5 }` in the consumer's rule configuration. Each excess method is a separate finding, so adding another method cannot reuse a single existing baseline allowance.

The export analysis resolves direct declarations, immutable local aliases, default and named exports, and explicit CommonJS/TypeScript export objects. It distinguishes TypeScript's type and value namespaces and overload signatures from runtime implementations. It follows visible public object, class and exported namespace members, while leaving private/protected class members and unexported namespaces or containers alone. It does not evaluate factories, inherited implementations, computed runtime keys or arbitrary mutations. Destructured exports are left to the existing export-syntax policy; their initializer is not assumed to be entirely public.

### Forwarding and meaningful adaptation

```ts
import { persist } from "./storage";

// Rejected: callers must learn an extra name for the same operation.
export const save = (order) => persist(order);
```

An adapter that validates inputs, changes arguments, handles errors or transforms results carries behavior and passes. Explicit `bind`, `call` and `apply` adapters also pass. Forwarding to a private implementation in the same file passes: that implementation can stay behind the public interface. Async/generator functions, defaulted/destructured parameters and accessors have distinct semantics and are outside the identity-forwarding check. TypeScript's erased `this` parameter does not count as a forwarded runtime argument. No automatic fix removes a public export.

Do not add dummy statements, unnecessary `async` or artificial argument transformations to silence this rule. Remove the redundant interface, concentrate useful behavior behind it, or record the reason for an intentional adapter in a precise override. Like direct re-exports, pass-through exports cannot be grandfathered through a lint baseline.

### Boolean data versus action selectors

```ts
// Rejected: the caller chooses which operation this module performs.
export const save = (draft: boolean) => (draft ? preview() : persist());

// Allowed: the boolean is domain data.
export const setEnabled = (enabled: boolean) => store({ enabled });

// Allowed: a value transformation.
export const label = (enabled: boolean) => (enabled ? "Enabled" : "Disabled");
```

The rule recognizes a sole `if/else` or conditional expression, optionally inside a sole return. Both branches must be calls or constructions. The selector must be a `boolean` annotation or a boolean default, and all reads of that parameter must belong to the condition. Private helpers, destructured options, untyped truthiness, one-sided guards and multi-statement orchestration are outside this deliberately narrow check. This is a reviewable syntax policy, not a proof that every boolean interface is poor design.

`sonarjs/no-selector-parameter` requires TypeScript parser services that Oxlint's JS plugin execution does not supply. Simply enabling it would silently add no enforcement. The syntax rule above is exercised against real Oxlint in both source and installed-package tests.

### Public method budgets

The method budget applies to callable members, not data-transfer fields. Inline implementations and immutable local aliases of functions count. Public or readonly TypeScript parameter properties with these callable defaults count as instance members; plain constructor parameters and type-only signatures do not. Class constructors, private/protected members and static blocks do not consume it. A getter/setter pair for the same property consumes one slot; instance and static members are distinct keys within the class's total budget. Data objects can have more than five properties. The budget does not infer inherited methods, imported member callability, arbitrary mutations or a factory's eventual return value.

Keep related private helpers inside a coherent module. The existing function/file/complexity limits remain maintenance budgets; they are not a measurement of depth. Do not scatter one concept across many files just to meet a number. Where the interface is small and the implementation is cohesive, a justified exact-file budget exception is preferable to exporting internal helpers or adding artificial abstraction layers. Do not measure depth by implementation-line/export ratios: padding code would improve the metric without helping a caller.

## Protect a module's runtime internals

The runtime Dependency Cruiser factory accepts module declarations. Each declaration adds a blocking `no-internal-imports/<name>` rule. Outside code may import only that module's listed entrypoints; the module's own files can use each other directly.

```js
// dependency-cruiser.config.mjs
import createRuntimeConfig from "@servrox/code-quality/dependency-cruiser/create-runtime-config";

const config = createRuntimeConfig({
  baseDir: import.meta.dirname,
  modules: [
    { name: "orders", root: "src/orders", entrypoints: ["index.ts"] },
    { name: "billing", root: "src/billing", entrypoints: ["public.ts"] },
  ],
});

export default {
  ...config,
  options: { ...config.options, tsConfig: { fileName: "tsconfig.json" } },
};
```

For `orders`, an outside import of `src/orders/index.ts` passes and an import of `src/orders/storage.ts` fails. Imports between files within `src/orders` pass. The graph checks resolved destinations, so a configured TypeScript alias does not hide a crossing. Roots are literal paths relative to `baseDir`, and entrypoints are literal paths relative to their module root. Invalid paths, empty entrypoints and ambiguous module declarations fail configuration validation. Symlinks within a declared root or entrypoint path below `baseDir`, including dangling links, are rejected at configuration creation because their resolved graph paths would differ from the declaration. Declare the real module directory and entrypoints instead.

Point `architecture.config` in `code-quality.config.mjs` to this file and include both callers and implementations in the scan roots. The full `quality:check` and `quality:report` run the graph; `quality:check:changed` runs lint/format only. Consumers must declare their domain modules because directory layout alone cannot establish the intended interface.

This factory retains runtime-only graph semantics: erased type-only imports are excluded before cycle detection and are not checked by the new runtime boundaries. Projects that also protect type dependencies need a separate type-inclusive boundary analysis through a mandatory extension. Keep that analysis separate from runtime-cycle detection. Unresolved imports, undeclared runtime dependencies and quality-tooling imports retain their existing checks.

When a separate source-boundary analysis owns module privacy, use `createRuntimeConfig({ baseDir })` for runtime safety and declare the modules only in that source analysis. The runtime factory's `modules` option is an alternative for projects that deliberately limit privacy checks to runtime dependencies. Do not duplicate module declarations across both graphs by default.

### Intentional public entrypoints

A stable module or package entrypoint can intentionally forward an internal implementation while keeping its path private. For that specific file, permit forwarding in the consumer's Oxlint config:

```js
{
  files: ["src/orders/index.ts"],
  rules: {
    "oxc/no-barrel-file": "off",
    "unicorn-js/no-useless-re-export": "off",
    "modularity/no-reexports": "off",
    "modularity/no-pass-through-exports": "off",
  },
}
```

The first two entries cover the re-export restrictions from Core and Strict; the last two cover Modularity. Keep the other limits active. If an intentional package entrypoint needs a wider export budget, also disable `modularity/max-exports` in that exact-file override. Keep `modularity/max-top-level-functions` enabled, and use `functionRestrictions` for its `eslint-js/no-restricted-syntax` options to retain the separate-function-binding restriction while allowing broader export syntax. See the [complete entrypoint recipe](architecture-guardrails.md#intentional-public-entrypoints). Do not exempt every `index.ts` or turn off module checks project-wide. The declared public entrypoint takes precedence over advice to import an implementation directly: outside callers must stay on the permitted interface.

## What the rest of the suite already enforces

| Architecture concern | Existing enforcement |
| --- | --- |
| Mutable exported bindings and parameter reassignment | Core's `import/no-mutable-exports` and `no-param-reassign` |
| Too many parameters and excessive control-flow complexity | Strict's parameter, nesting, cyclomatic and cognitive complexity limits |
| Unused public exports and dependencies | Knip with consumer-owned entrypoints/project coverage |
| Copied logic that can drift | jscpd and SonarJS identical-function checks |
| Runtime cycles | Shared Dependency Cruiser runtime-cycle rule |
| Meaningless re-export layers | Modularity's binding-aware re-export rule |

The architecture skill remains useful for information leakage that is not visible in imports, required call ordering, domain cohesion, missing behavioral tests and deciding whether an adapter earns its interface. A green lint result does not settle those design questions.

## Sources

- [John Ousterhout: A Philosophy of Software Design](https://web.stanford.edu/~ouster/cgi-bin/book.php).
- [Ousterhout's discussion of interfaces, depth and information hiding, SE Radio 520](https://se-radio.net/2022/07/episode-520-john-ousterhout-on-a-philosophy-of-software-design/).
- [Matt Pocock: improve-codebase-architecture](https://github.com/mattpocock/skills/blob/main/skills/engineering/improve-codebase-architecture/SKILL.md).
- [Matt Pocock: codebase-design](https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/SKILL.md).
- [Oxlint: mutable exports](https://oxc.rs/docs/guide/usage/linter/rules/import/no-mutable-exports).

The numeric thresholds and syntactic scopes are this package's policy choices, not rules prescribed verbatim by these authors.
