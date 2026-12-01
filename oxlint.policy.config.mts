import antiSlop from "./oxlint/anti-slop.mjs";
import modularity from "./oxlint/modularity.mjs";
import strict from "./oxlint/strict.mjs";

export default {
  categories: { correctness: "off" },
  env: { node: true, browser: false },
  extends: [strict, modularity, antiSlop],
  overrides: [
    {
      // These schema owners decode external reports and stored baselines. Their public
      // contracts deliberately accept unknown so malformed JavaScript callers are validated.
      files: ["src/baseline.mts", "quality/lint-baseline.mts"],
      rules: { "anti-slop/no-unknown-parameters": "off" },
    },
    {
      // The generic JSON reader returns unknown; each caller applies its owning schema.
      files: ["quality/manifest.mts"],
      rules: { "anti-slop/no-unknown-returns": "off" },
    },
    {
      // Keep the original JSON snapshot intact for the concurrent-edit check. Normalizing
      // it before comparison would lose fields and could overwrite a changed baseline.
      files: ["quality/baselines.mts"],
      rules: { "anti-slop/no-unknown-parameters": "off" },
    },
    {
      // These adapters intentionally load validated consumer configs or resolved tool entrypoints.
      files: ["quality/config.mts", "check/tool-process.mts", "scripts/check.mts"],
      rules: { "import/no-dynamic-require": "off" },
    },
    {
      files: [
        "oxlint/core.mts",
        "oxlint/react.mts",
        "oxlint/playwright.mts",
        "oxlint/anti-slop.mts",
        "dependency-cruiser/runtime.cts",
      ],
      rules: { "modularity/no-reexports": "off" },
    },
    {
      // Preserve the established diagnostic constant at the declared public baseline entrypoint.
      files: ["src/baseline.mts"],
      rules: { "modularity/no-reexports": "off" },
    },
  ],
  ignorePatterns: ["**/*.d.{ts,mts,cts}", "**/*.mjs", "**/*.cjs"],
};
