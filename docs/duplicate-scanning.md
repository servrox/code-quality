# Duplicate scan coverage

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
