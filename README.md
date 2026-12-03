# @servrox/code-quality

![Abstract code with diagnostic markers and a dependency graph](./docs/assets/code-quality-banner.svg)

[![npm version](https://img.shields.io/npm/v/%40servrox%2Fcode-quality)](https://www.npmjs.com/package/@servrox/code-quality) [![Package checks](https://github.com/servrox/code-quality/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/servrox/code-quality/actions/workflows/ci.yml) [![Apache-2.0 license](https://img.shields.io/badge/license-Apache--2.0-blue)](https://github.com/servrox/code-quality/blob/main/LICENSE)

Share linting, formatting, duplication, and dependency rules across TypeScript projects. The package provides versioned Ultracite and Oxc presets tested together. Each consumer owns its framework selection and scan paths.

## Quick start

Use Node.js **24.15.0 or newer** and the repository's existing package manager. Resolve the current stable published release during setup, repair or an explicit update. The CLI can prepare common root scripts and matching tool dependencies.

```sh
npm view @servrox/code-quality@latest version engines peerDependencies dist.integrity deprecated --json
pnpm dlx @servrox/code-quality@latest setup
pnpm dlx @servrox/code-quality@latest setup --apply
pnpm install
```

Use the package runner for your repository, such as `npm exec --package=@servrox/code-quality@latest -- code-quality setup` or `yarn dlx -p @servrox/code-quality@latest code-quality setup`. Run the command from the repository root. Setup and repair preview changes by default. Apply after reviewing any occupied script names and incompatible tool declarations.

Setup and repair edit `package.json`. They update the previous standard `quality:fix` script from `code-quality fix` to `code-quality fix --scope all`. If setup reports an occupied script, review its manifest entry even if the referenced file was deleted. If a tool version conflicts, review the version required by the chosen release before changing the pin.

If `pnpm dlx` reports multiple binaries, check which release it resolved. Releases before 0.3.0 did not include the setup command. Use `pnpm dlx --package=@servrox/code-quality@0.3.0 code-quality setup` to select the release and executable explicitly.

The exact version in that command selects the setup CLI. The subsequent install still resolves the `latest` entry in the manifest. If the release-age policy selects an older version, wait for the intended release to become eligible or, if your policy allows it, use a package-specific exception for that install:

```sh
pnpm --config.minimum-release-age-exclude=@servrox/code-quality install
pnpm list @servrox/code-quality --depth 0
```

Keep `"@servrox/code-quality": "latest"` in root devDependencies and commit the concrete resolution in the existing lockfile. At update time refresh the package's lockfile resolution with your package manager and verify the selected version against the registry's stable release. Some release-age policies resolve an older version. Report the blocked version and keep the qualified lockfile when that happens. Use frozen installs for CI and normal verification. The runner uses the installed tools and does not consult the registry.

### Configure the full suite

Without `code-quality.config.mjs`, the suite uses the repository root as its source scope. Oxlint and Oxfmt exclude dependency and generated-output directories and discover native configs. Knip uses native config discovery. Dependency Cruiser uses its conventional root config or the shared cycle rule with dependency and generated-output exclusions. jscpd uses the shared duplicate policy.

The shared cycle fallback also reads a root `tsconfig.json`, when present, so TypeScript path aliases and import emit settings apply to the graph. For custom TypeScript config paths or workspace-specific settings, provide a native Dependency Cruiser config. Its settings take precedence over the fallback.

Create `code-quality.config.mjs` to set maintained roots, point to custom tool configs or define scopes, baselines and extensions. The suite validates the file when present.

```js
export default {
  roots: ["src", "test"],
  lint: { config: "oxlint.config.ts", typeAware: true },
  format: { config: "oxfmt.config.ts" },
  deadcode: { config: "knip.config.ts" },
  duplicates: {},
  architecture: { config: ".dependency-cruiser.cjs", roots: ["src"] },
};
```

Set Knip's project and entrypoints to the actual workspace layout and import the shared Dependency Cruiser preset in the architecture config before adding local boundaries. Lint, format, duplicates and architecture accept their own `roots`. Lint and format accept `ignorePath`, `disableNestedConfig` and `threads`. A repository that needs more than one Oxlint config lists them in `lint.passes`. Each pass has its own config, type-aware setting, nested-config switch, roots, ignore path and thread count. Check, fix, report and the lint baseline include every pass. The single object remains the one-pass form. Duplicate settings accept extra `ignore` patterns and an `artifactIgnore` replacement for default artifact exclusions; see [duplicate scan coverage](docs/duplicate-scanning.md). Configure scope and tool settings without copying the shared presets.

Prefer the [combined preset configuration](#configure-a-project) below. If Core and Strict/Modularity/Anti-Slop run in separate configs, apply the exported compatibility configuration after Core:

```ts
import { coreCompatibility } from "@servrox/code-quality/oxlint/anti-slop";
import core from "@servrox/code-quality/oxlint/core";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [core, coreCompatibility],
  options: { typeAware: true },
});
```

`coreCompatibility` carries the Core rule overrides required by Anti-Slop without enabling its plugin in the Core pass. This prevents contradictory advice such as requesting `Reflect.apply` in one pass and rejecting it in another. Keep the separate policy config extending Strict, Modularity and Anti-Slop, and register both configs:

```js
const lint = {
  passes: [
    { name: "core", config: "oxlint.config.ts", typeAware: true },
    { name: "policy", config: "oxlint.policy.config.mjs" },
  ],
};
```

Pass identities must be unique. Each pass defaults to its normalized config path; use an explicit `name` when reusing one config with different settings, or when its identity must survive a config-file rename. Reports retain each pass's coverage count. Selected checks and fixes require the type-aware peer only for passes with supported files remaining after native ignores. Full checks and doctor still require the peer for every configured type-aware pass.

Doctor and selected-command preflight resolve native `options.typeAware` and `options.typeCheck` through Oxlint, including inherited configurations. A suite setting of `typeAware: true` enables the CLI flag; `false` only omits that flag and does not disable a native type-aware option. Native `options.typeCheck: true` also requires native `options.typeAware: true` or a suite `typeAware: true`; doctor rejects the invalid combination. TypeScript coverage and optional peer checks follow the effective setting.

`--scope all` selects maintained lint and format files recursively from the repository root, just like `-- .`. A consumer-defined `scopes.all` takes precedence. The consumer-owned `scopes` map in `code-quality.config.mjs` accepts repo-relative file globs for recurring focused selections. Each pattern must select maintained source. Run `pnpm run quality:check --scope consultation` for a configured scope named `consultation`. Set `changedBase: "origin/main"` to use that branch's merge base with HEAD. An explicit `--base REF` compares against that ref.

For additional mandatory checks, put their existing root script names in `extensions`, for example `extensions: ["check:import-boundaries"]`. The suite runs each script with the owning package manager and propagates failure. Knip, duplicates or architecture can use `{ exception: { reason, owner, revisit } }` when a reviewed repo decision establishes a blocker or inapplicability. The report identifies the gap.

| Root script | Scope |
| --- | --- |
| `quality:check` | All five tools and repo extensions, including source checkouts without Git |
| `quality:check:changed` | Git-selected files through Oxlint and Oxfmt |
| `quality:report` | Findings and coverage, including `--json` |
| `quality:fix` | Apply supported fixes in `all` by default, or select paths (`-- PATH...`) or a named scope (`--scope NAME`) |
| `quality:doctor` | Check manifest scripts, tool peers and configured paths |

Run the full check before and after the fix. For a smaller fix, append paths or a configured scope:

```sh
pnpm run quality:check
pnpm run quality:fix
pnpm run quality:check
```

```sh
pnpm run quality:fix -- src/orders/ tests/orders.test.ts
pnpm run quality:fix --scope consultation
pnpm exec code-quality fix -- .
```

Paths are relative to the repository root. Directories expand recursively within the configured lint and format roots; overlapping selections run each file once per applicable lint pass. Native ignores, supported extensions and formatter language associations still apply. Dependency/VCS directories and symlink descendants are skipped. Default discovery also excludes common generated directories; explicit tool configurations control whether directories such as `src/build` are maintained. Missing paths, empty selections and directories with no supported, non-ignored files fail before edits. Explicit file targets retain their strict preflight. Configuration failures, parser failures and unclassified Oxlint diagnostics in any selected lint pass stop every fix before files are changed; ordinary lint and type-check findings still allow native fixes. Fixes run all applicable lint passes and formatting, then recheck the selection. Coding skills can choose the target and invoke this shared command.

Oxlint findings without source positions remain visible. File diagnostics without a rule code appear as `oxlint(unclassified-diagnostic)` and always fail the lint gate. Baselines cannot absorb them or Oxc parser diagnostics such as `TS(7059)`. Ordinary native type-check findings such as `typescript(TS2322)` remain eligible for reviewed baselines.

Run the full check in required CI after a frozen install. Valid reports can include failing findings. Use `quality:check` for the blocking exit status. Setup edits the manifest; explicitly import the shared presets into native configs and verify a representative rejecting case. A successful doctor check establishes configuration and tool coverage, not that every intended preset or framework rule is active. Keep compiler, framework and test checks as required extensions where appropriate.

### Existing findings

Use the zero-findings gate by default and fix findings within the authorized scope. Reuse an existing owner decision when it approves a measured migration baseline. To capture eligible debt, explicitly configure a `baseline` path on lint, deadcode, duplicates or architecture. Run `pnpm exec code-quality baseline create lint` for lint and review the resulting diff before adoption. Use `baseline prune lint` to make fixes permanent. These commands accept `deadcode`, `duplicates` or `architecture` as well. Keep unclassifiable findings, invalid TypeScript configuration and process failures blocking; they cannot become migration debt. Duplicate baselines track clone fingerprints and retain a total limit, which defaults to 3% when a baseline is configured. Specify a justified `threshold` if the accepted migration requires another limit. Zero duplicates is the default without a baseline.

### Configure a project

`oxlint.config.ts`:

```ts
import antiSlop from "@servrox/code-quality/oxlint/anti-slop";
import core from "@servrox/code-quality/oxlint/core";
import modularity from "@servrox/code-quality/oxlint/modularity";
import strict from "@servrox/code-quality/oxlint/strict";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [core, strict, modularity, antiSlop],
  env: { node: true, browser: false },
  options: {
    typeAware: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
  },
  ignorePatterns: [...(core.ignorePatterns ?? []), "**/_generated/**"],
});
```

`oxfmt.config.ts`:

```ts
import shared from "@servrox/code-quality/oxfmt";
import { defineConfig } from "oxfmt";

export default defineConfig({
  ...shared,
  ignorePatterns: [...(shared.ignorePatterns ?? []), "pnpm-lock.yaml"],
});
```

Projects keep root-only Oxlint options at their root. Environments, ignores and framework-specific paths remain explicit in each consumer. React applies only to React workspaces. Enable other framework tooling when the project adopts it.

For an existing codebase, run the additional checks directly and fix the reported findings. Use the optional baseline helpers only after the maintainer explicitly approves a scoped migration exception.

Run `pnpm run quality:check` from the project root. Commit the manifest and lockfile with your project configs.

### Adapt the presets to a monorepo

Declare framework roots in the consumer config. Apply React rules to Next.js and other React workspaces, including their TypeScript hooks. Include explicit ESM/CommonJS extensions (`.mjs`, `.cjs`, `.mts`, `.cts`) so those modules receive the same checks. Apply the Next.js plugin and its root setting to the Next.js apps. List shared UI packages explicitly.

```ts
import react from "@servrox/code-quality/oxlint/react";
import { defineConfig } from "oxlint";

const nextRoots = ["apps/storefront", "apps/admin"];
const nextFiles = nextRoots.map((root) => `${root}/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}`);

export default defineConfig({
  // Add these settings and overrides to the quick-start config.
  settings: { next: { rootDir: nextRoots } },
  overrides: [
    {
      files: nextFiles,
      env: { browser: true },
      plugins: [...react.plugins, "nextjs"],
      rules: react.rules,
    },
    {
      files: [
        "apps/docs/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
        "packages/ui/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
      ],
      env: { browser: true },
      plugins: react.plugins,
      rules: react.rules,
    },
  ],
});
```

Set import aliases, ordering, and Tailwind helpers in the consumer's formatter config. For Tailwind v4, resolve the stylesheet path from the config file so it is stable when invoked from different workspace directories.

```ts
import path from "node:path";

import shared from "@servrox/code-quality/oxfmt";
import { defineConfig } from "oxfmt";

export default defineConfig({
  ...shared,
  sortImports: { ...shared.sortImports, internalPattern: ["@repo/", "@/"] },
  sortTailwindcss: {
    ...shared.sortTailwindcss,
    functions: ["clsx", "cn", "cva"],
    stylesheet: path.resolve(import.meta.dirname, "packages/ui/src/styles/globals.css"),
  },
});
```

Use precise ignore patterns for generated artifacts. For package entrypoints declared in a manifest, an exact-file Oxlint override can retain `functionRestrictions` from `@servrox/code-quality/oxlint/modularity` as the `eslint-js/no-restricted-syntax` options. If the entrypoint deliberately exceeds the ordinary export budget, also set `modularity/max-exports` to `off`; the inherited `modularity/max-top-level-functions` rule retains the function budget. Set `modularity/no-reexports` to `off` when the entrypoint intentionally forwards exports, and disable `modularity/no-uncountable-exports` only when broader CommonJS export syntax is intentional. See [exact-file entrypoint exceptions](docs/architecture-guardrails.md#intentional-public-entrypoints).

### Set up with a coding agent

Use the [Agent Skills repository](https://github.com/stark-ai-de/agent-skills) for installation and usage instructions for your agent. Give the agent this setup prompt from your project root.

> Set up `@servrox/code-quality` using the [package quick start](https://github.com/servrox/code-quality#quick-start). Inspect the existing lint and format configs, package scripts, and CI first. Use an exact public npm version, or a reviewed full Git SHA if the version is unavailable. Wire the presets into the existing config, run the project's checks, and fix the reported findings. Get explicit maintainer approval before creating or using a baseline.

## Choose which files to check

`code-quality-check` runs Oxlint and Oxfmt from the Git root and never applies fixes or refreshes the Git index. Both tools use the consumer's config discovery, supported file types, ignore rules, and language associations. With separate configs, pass `--oxlint-config <path>` and `--oxfmt-config <path>` (relative to the invoking directory). Lint warning limits apply to the complete selection.

| Scope | Files checked |
| --- | --- |
| `changed` (default) | Working-tree differences from `HEAD` or an explicit `--base <ref>`, plus non-ignored untracked files. Before the first commit, the default checks all tracked and non-ignored untracked working files. An explicit base must resolve to a commit. |
| `staged` | Files changed in the Git index. If a selected path also has unstaged changes or carries an `assume-unchanged` / `skip-worktree` flag, the command exits before checking to avoid checking different content from the one being committed. Clear those index flags before checking staged content. |
| `unstaged` | Working-tree differences from the index, plus non-ignored untracked files |
| `all` | Tracked files and non-ignored untracked files in the working tree |

Scopes select whole files and skip deleted paths, symlinks, and paths outside the checkout. Git pathspecs after `--` are relative to the Git root, including when invoked from a subdirectory. A check with no selected files succeeds without launching the tool. If a tool ignores every selected file or supports none of them, its check also succeeds without scanning other files.

Git selection compares file content without external diff or `textconv` display drivers, so those drivers cannot hide changes or write textconv caches. Selected filenames are passed literally to the tools, including names beginning with `!`.

```sh
pnpm exec code-quality-check --scope staged --check lint
pnpm exec code-quality-check --scope unstaged --check format
pnpm exec code-quality-check --scope changed --base "$(git merge-base HEAD origin/main)" -- apps packages
pnpm exec code-quality-check --scope all
```

Choose the base explicitly for branch or PR comparisons. Checks that need a full graph, such as dependency analysis and duplicate detection across unchanged files, have their own commands.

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

Dependency Cruiser is an **optional peer**. Install `dependency-cruiser@18.9.0` only when using that export. Its analyzer requires a supported TypeScript compiler API; projects using TypeScript 7.0 can supply TypeScript 6.0.3 to that tool through pnpm `packageExtensions`, as this repository does for tests.

When enforcing application imports against external tooling, retain dependency edges into `node_modules` with `doNotFollow`; excluding those targets completely would remove the edges that the boundary rule needs.

The opt-in runtime preset adds errors for unresolved imports, installed npm dependencies omitted from the manifest or whose manifest classification is unknown, and runtime imports of `@servrox/code-quality`. Pass the runtime roots to `depcruise` from the consumer and add its own package boundaries and TypeScript aliases there. If the consumer ships runtime code without its devDependencies, it can also add a scoped `npm-dev` rule. Packaged Electron apps can resolve Electron as a devDependency while providing it at runtime, so apply that rule only where the manifest classification reflects deployment.

Dependency Cruiser 18.9.0 checks `package.json` import aliases such as `#foo` against the alias name instead of the mapped npm package. These aliases are excluded only from the declaration rule to avoid rejecting valid imports. The consumer must validate the mapped packages' manifest declarations. Unresolved aliases and aliases importing quality tooling still fail their respective rules.

Runtime-cycle analysis excludes erased type-only imports **before** detecting cycles. Filtering a reported cycle afterwards can miss a runtime cycle when shorter type-only cycles overlap it. Supply the project's actual TypeScript configuration: the graph follows its emit semantics. For native TypeScript type-stripping runtimes, use `verbatimModuleSyntax: true` so unused value imports remain runtime edges.

### Enforce module interfaces and dependency direction

The [architecture guardrails guide](./docs/architecture-guardrails.md) shows how to declare domain modules, their exact public entrypoints and allowed dependencies. The new boundary factory checks resolved imports, including erased TypeScript references, so relative paths and configured aliases obey the same policy. It rejects private imports, forbidden module dependencies and unresolved references.

Keep runtime cycles in the existing architecture gate and register the separate source-boundary check as a required quality extension. The guide includes the complete script and config wiring, examples, exact-file facade exceptions and migration considerations. These rules help preserve cohesive modules with deliberate interfaces; they do not prove semantic cohesion or require further file splitting.

Consumers already using the Strict preset receive two additional errors on upgrade: exported TypeScript functions need explicit parameter and return contracts, and computed `require()` / `import()` arguments are rejected. Private helpers retain inference, JavaScript does not require TypeScript annotations, and literal lazy imports remain supported. Intentional dynamic adapters need a documented, narrowly scoped exception.

### Runtime analysis from another directory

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

## Duplicate checks

Install the optional `jscpd@5.4.3` peer to use the `code-quality-duplicates` CLI. Start with the strict check. It prints jscpd's clone locations and summary table and fails for any detected duplication.

```sh
pnpm exec code-quality-duplicates check -- src
```

The scanner runs directly with jscpd. The optional `dry-refactoring` skill is independent of the package and CI.

For an explicitly approved migration, create and use a native baseline:

```sh
pnpm exec code-quality-duplicates update-baseline --baseline tools/duplicates.json -- src
pnpm exec code-quality-duplicates check --baseline tools/duplicates.json -- src
```

A baseline-backed check defaults to 3% duplicated lines and fails on any new clone. Reuse the same roots and exclusions in each mode. Use `--ignore <glob>` for extra exclusions and `--threshold` to set an explicit limit. The destination directory must exist. For a symlinked baseline, pass the target file when updating it.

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

### Deep-module architecture checks

The Modularity preset also rejects exported pass-through functions and narrow boolean action selectors, and limits the public methods on exported classes and objects. These rules give coding agents immediate feedback on interface design. Meaningful adapters, boolean domain data and private implementations remain valid within the documented scopes.

Use `createRuntimeConfig({ modules: [{ name: "orders", root: "src/orders", entrypoints: ["index.ts"] }] })` to prevent outside runtime imports of that module's internals. Declare the actual module roots in each consumer; the factory retains the existing runtime checks. Erased type-only imports are outside this runtime policy.

See [Deep modules](https://github.com/servrox/code-quality/blob/main/docs/deep-modules.md) for rule examples, intentional public-entrypoint overrides, the existing rules that support this design, and the architectural questions that still need review. The file/function budgets remain unchanged; a smaller file is not evidence of a deeper module.

## Baseline helpers

Use these helpers only for an explicitly approved migration exception.

`normalizeLint` validates Oxlint JSON; `normalizeKnip` validates Knip 6 JSON and accepts optional `{ configurationHints, configFile }` context. Configuration hints become findings, so an ignore or workspace pattern that matches nothing fails the dead-code gate. Existing one-argument calls remain valid. `createBaseline` groups findings by file, rule and normalized message. `findRegressions` compares the current values with committed allowances. Uncountable module syntax is reported with an allowance of zero alongside other regressions. Baseline creation rejects that syntax.

The quality CLI stores multi-pass lint baselines in a version 2 envelope, partitioned by pass identity. Allowances from one pass cannot cover new findings in another. Existing version 1 baselines remain supported for a single pass; adding multiple passes requires a newly created and reviewed baseline, preferably at a new path. A pooled version 1 baseline is rejected for multiple passes. Named-scope fixes and reports use the same approved baseline policy as explicit-file fixes and reports; selected checks retain their stricter behavior.

Lint allowances identify a file, rule and normalized message, with count/value budgets within each pass. They do not fingerprint a unique code occurrence: replacing a finding with an indistinguishable one can reuse its allowance. Review the diff as well as the gate.

The binding-aware Modularity rules now report function budgets as `modularity(max-top-level-functions)`, export budgets as `modularity(max-exports)`, and uncountable CommonJS syntax as `modularity(no-uncountable-exports)`. These findings formerly used `eslint-js(no-restricted-syntax)`. Existing numeric allowances are not migrated automatically; review actual findings when upgrading. Uncountable syntax remains blocking under both old and new identities. Overload signatures and merged declarations share the budget for their distinct public name, and local runtime bindings of `module`, `exports`, `Object` or `Reflect` do not imply CommonJS globals. Transparent TypeScript assertions, `satisfies` and non-null wrappers preserve export and function counts; each function in a grouped variable declaration consumes its own slot.

`quality:doctor` uses Oxlint's own file discovery and the package-owned native TypeScript **7.0.2** CLI to inspect project membership for explicitly type-aware passes. Native compiler inspection handles JSONC, inherited configs, explicit `files`, imported source files, project references and include patterns. Invalid configurations are reported separately from uncovered files. Inspection is lazy, caches each project within a run, and does not emit JavaScript, build info, traces or profiles. It uses no legacy TypeScript JavaScript compiler API.

The quality package has no TypeScript peer requirement. Consumers keep ownership of their compiler versions: `setup` does not add or replace `typescript`, including workspace-specific pins. Packed-consumer tests use TypeScript 7.0.2 for both the root and website workspace with strict peer validation. Doctor checks membership; keep the repository's own type checking, framework diagnostics and build checks.

The repository source, build, doctor and consumer fixtures use TS7. Two upstream tools still require a tool-local legacy compiler: Dependency Cruiser 18.9.0 needs the TS6 compiler API on stable TS7.0, and SonarJS 4.2.3 declares `typescript >=5 <6.1.0`. Dependency Cruiser's native API support starts at TS7.1, currently beta. The existing pnpm `packageExtensions` supplies TS6 only to Dependency Cruiser; SonarJS installs its own dependency. These do not replace the repository's TS7 compiler. A completely TS6-free dependency tree requires compatible upstream releases or replacement checks that preserve runtime cycles, JSDoc/ambient type imports and the existing SonarJS rules. See [Dependency Cruiser's TS7 support](https://github.com/sverweij/dependency-cruiser/blob/main/doc/faq.md#q-does-dependency-cruiser-work-with-typescript-7-the-native-compiler) and [SonarJS's dependency manifest](https://registry.npmjs.org/eslint-plugin-sonarjs/4.2.3).

Knip member and catalog identities retain their declared owner, for example `First["Unused"]`; an allowance for one enum, namespace or catalog cannot cover a same-named member in another. Export/type identities use the declaration's name: their reported namespace is a consumer-local import alias, so changing that alias does not change the budget.

- New groups or occurrences fail.
- Increased numeric metrics fail even when the diagnostic count stays constant.
- Source-line movement in supported Sonar messages is normalized.
- Within an identical group, metrics are compared in descending order.
- Improvements become permanent when the consumer prunes and commits its baseline.
- Uncountable module syntax cannot be grandfathered; fix it or scope a deliberate entrypoint exception in the project.
- Missing, malformed or unclassified reports fail closed.

Baseline storage, command orchestration and migration approval remain with each consumer. Native jscpd/Dependency Cruiser baselines likewise stay project-local.

## Develop and verify

Requires Node **>=24.15.0** and pnpm **12.16.1**.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

`verify` runs:

1. A clean TypeScript 7 build and strict source type checking.
2. Core/type-aware lint, formatting, policy and exported-file checks.
3. Real Oxlint contract/import fixtures, module-interface and dependency-direction fixtures, baseline tests and runtime-cycle regression tests.
4. `pnpm pack`, installation outside the checkout, all runtime exports, actual ESLint/SonarJS/Anti-Slop plugin execution, a mandatory boundary extension through the full suite, Git-scoped lint and format checks, and strict consumer types.

Maintained implementation, tooling and test helpers are TypeScript (`.mts` for ESM, `.cts` for CommonJS compatibility). `pnpm build` cleans generated outputs and compiles them with stable TypeScript 7.0.2. Runtime `.mjs`/`.cjs` paths and public exports remain stable. Generated JavaScript is ignored by git and source linting; the npm artifact contains compiled JavaScript, public declarations and runtime assets. It does not ship implementation TypeScript or require Node to strip types inside `node_modules`. Sibling declarations remain checked by the packed consumer. `pnpm test`, `test:package` and `prepack` build first; `prepare` also supports installation from a source checkout. Repository policy has narrow, documented exceptions for schema decoders that accept `unknown` and the raw JSON snapshots used to prevent concurrent baseline edits from being overwritten. Published consumer presets keep their existing rules.

The install smoke test clears `NODE_PATH` and checks that source tests, development scripts and repository configs are absent from the installed package. CI uses pinned actions and runs on Node 24.15.0 and Node 26.

## Contributing and security

See the [contribution guide](https://github.com/servrox/code-quality/blob/main/CONTRIBUTING.md) for changes and release steps, the [changelog](https://github.com/servrox/code-quality/blob/main/CHANGELOG.md) for consumer-visible changes, and the [security policy](https://github.com/servrox/code-quality/blob/main/SECURITY.md) for private reporting.

This project is licensed under [Apache-2.0](https://github.com/servrox/code-quality/blob/main/LICENSE).
