# Configuration

[Install the package](installation.md), then keep source roots, framework choices, and native tool configs in the consumer repository. The package supplies shared presets; the consumer owns their application.

## Suite configuration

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

Set Knip's project and entrypoints to the actual workspace layout and import the shared Dependency Cruiser preset in the architecture config before adding local boundaries. Lint, format, duplicates and architecture accept their own `roots`. Lint and format accept `ignorePath`, `disableNestedConfig` and `threads`. A repository that needs more than one Oxlint config lists them in `lint.passes`. Each pass has its own config, type-aware setting, nested-config switch, roots, ignore path and thread count. Check, fix, report and the lint baseline include every pass. The single object remains the one-pass form. Duplicate settings accept extra `ignore` patterns and an `artifactIgnore` replacement for default artifact exclusions; see [duplicate scan coverage](duplicate-scanning.md). Configure scope and tool settings without copying the shared presets.

See [scopes](commands.md#scopes) for reusable file selections and [baselines](baselines.md) for approved migration debt.

## Configure a project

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

## Multiple lint passes

Prefer the [combined preset configuration](#configure-a-project). If Core and Strict/Modularity/Anti-Slop run in separate configs, apply the exported compatibility configuration after Core:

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

## Type-aware linting and TypeScript coverage

Doctor and selected-command preflight resolve native `options.typeAware` and `options.typeCheck` through Oxlint, including inherited configurations. A suite setting of `typeAware: true` enables the CLI flag; `false` only omits that flag and does not disable a native type-aware option. Native `options.typeCheck: true` also requires native `options.typeAware: true` or a suite `typeAware: true`; doctor rejects the invalid combination. TypeScript coverage and optional peer checks follow the effective setting.

`quality:doctor` uses Oxlint's own file discovery and the package-owned native TypeScript **7.0.2** CLI to inspect project membership for explicitly type-aware passes. Native compiler inspection handles JSONC, inherited configs, explicit `files`, imported source files, project references and include patterns. Invalid configurations are reported separately from uncovered files. Inspection is lazy, caches each project within a run, and does not emit JavaScript, build info, traces or profiles. It uses no legacy TypeScript JavaScript compiler API.

The quality package has no TypeScript peer requirement. Consumers keep ownership of their compiler versions: `setup` does not add or replace `typescript`, including workspace-specific pins. Packed-consumer tests use TypeScript 7.0.2 for both the root and website workspace with strict peer validation. Doctor checks membership; keep the repository's own type checking, framework diagnostics and build checks.

[Tool compatibility](reference.md#typescript-tool-compatibility) explains the separate compiler dependencies of Dependency Cruiser and SonarJS.

## Monorepos

Declare framework roots in the consumer config. Apply React rules to Next.js and other React workspaces, including their TypeScript hooks. Include explicit ESM/CommonJS extensions (`.mjs`, `.cjs`, `.mts`, `.cts`) so those modules receive the same checks. Apply the Next.js plugin and its root setting to the Next.js apps. List shared UI packages explicitly.

```ts
import react from "@servrox/code-quality/oxlint/react";
import { defineConfig } from "oxlint";

const nextRoots = ["apps/storefront", "apps/admin"];
const nextFiles = nextRoots.map((root) => `${root}/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}`);

export default defineConfig({
  // Add these settings and overrides to the project config above.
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

Use precise ignore patterns for generated artifacts. For package entrypoints declared in a manifest, an exact-file Oxlint override can retain `functionRestrictions` from `@servrox/code-quality/oxlint/modularity` as the `eslint-js/no-restricted-syntax` options. If the entrypoint deliberately exceeds the ordinary export budget, also set `modularity/max-exports` to `off`; the inherited `modularity/max-top-level-functions` rule retains the function budget. Set `modularity/no-reexports` to `off` when the entrypoint intentionally forwards exports, and disable `modularity/no-uncountable-exports` only when broader CommonJS export syntax is intentional. See [exact-file entrypoint exceptions](architecture-guardrails.md#intentional-public-entrypoints).

## Extensions and exceptions

For additional mandatory checks, put their existing root script names in `extensions`, for example `extensions: ["check:import-boundaries"]`. The suite runs each script with the owning package manager and propagates failure. Knip, duplicates or architecture can use `{ exception: { reason, owner, revisit } }` when a reviewed repo decision establishes a blocker or inapplicability. The report identifies the gap.

For module entrypoints and allowed dependency direction, follow the [architecture guardrails guide](architecture-guardrails.md). Keep compiler, framework, and test checks as required extensions where appropriate.
