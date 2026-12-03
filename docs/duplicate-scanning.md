# Duplicate checks and scan coverage

## Standalone CLI

Install the optional `jscpd@5.4.3` peer to use the `code-quality-duplicates` CLI. Start with the strict check. It prints jscpd's clone locations and summary table and fails for any detected duplication.

```sh
pnpm exec code-quality-duplicates check -- src
```

The scanner runs directly with jscpd. The optional `dry-refactoring` skill is independent of the package and CI.

### Approved migration baseline

For an explicitly approved migration, create and use a native baseline:

```sh
pnpm exec code-quality-duplicates update-baseline --baseline tools/duplicates.json -- src
pnpm exec code-quality-duplicates check --baseline tools/duplicates.json -- src
```

A baseline-backed check defaults to 3% duplicated lines and fails on any new clone. Reuse the same roots and exclusions in each mode. Use `--ignore <glob>` for extra exclusions and `--threshold` to set an explicit limit. The destination directory must exist. For a symlinked baseline, pass the target file when updating it.

For suite-level migration commands and approval policy, see [Baselines](baselines.md#existing-findings).

## Suite scan coverage

The quality suite excludes common generated artifacts from duplication checks by default. These patterns include directories named `build`, `dist`, `generated`, `_generated`, and `coverage`, even when they appear inside a source root. Selecting `src/build` as a root does not override those patterns.

Use `duplicates.artifactIgnore` in `code-quality.config.mjs` when a directory with one of those names contains maintained source. This array replaces the preset's artifact exclusions. An omitted setting preserves the preset; an empty array removes the artifact exclusions. `duplicates.ignore` continues to add exclusions to either choice. Dependency and VCS trees (`node_modules`, `.git`, `.hg`, and `.svn`) remain excluded at every depth.

## Restore maintained build code

For a source tree where all files under `src/build` are maintained:

```js
export default {
  roots: ["src"],
  lint: { config: "oxlint.config.ts" },
  format: { config: "oxfmt.config.ts" },
  deadcode: { config: "knip.json" },
  duplicates: {
    roots: ["src/build"],
    artifactIgnore: [],
  },
  architecture: { config: ".dependency-cruiser.cjs" },
};
```

Set duplicate roots to `["src"]` to compare those files with the rest of the maintained source as well. The scanner applies artifact exclusions to the selected roots and their descendants, so the replacement also covers a mixed tree containing both ordinary source directories and maintained build code.

## Keep the other preset exclusions

To remove only the blanket `build` exclusion while retaining the other preset patterns, import the preset and filter that exact pattern:

```js
import duplicatePreset from "@servrox/code-quality/jscpd" with { type: "json" };

// Inside the complete code-quality.config.mjs configuration:
const duplicates = {
  roots: ["src"],
  artifactIgnore: duplicatePreset.ignore.filter((pattern) => pattern !== "**/build/**"),
  ignore: ["src/build/cache/**"],
};
```

Assign this object to the configuration's `duplicates` field. The `ignore` entry excludes the actual generated cache without excluding its maintained parent. Paths and patterns are evaluated from the repository root, as with the existing `ignore` setting.

## Check behavior

`artifactIgnore` controls the preset's artifact globs only. Native jscpd selection, including `.gitignore` handling and supported file types, still applies. The suite still requires zero duplication unless a threshold or reviewed baseline is configured. A scan that analyzes no source files fails, including when a replacement pattern or the default patterns exclude the entire selection. The same selection policy applies to checking, reporting, and duplicate baseline creation and pruning.

This setting belongs to the quality suite. The standalone `code-quality-duplicates` command keeps its existing preset exclusions and additive `--ignore` flags. Direct users of the exported jscpd preset can configure their own native jscpd ignore list.
