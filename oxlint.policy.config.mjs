import antiSlop from "./oxlint/anti-slop.mjs";
import modularity from "./oxlint/modularity.mjs";
import strict from "./oxlint/strict.mjs";

export default {
  categories: { correctness: "off" },
  env: { node: true, browser: false },
  extends: [strict, modularity, antiSlop],
  overrides: [
    {
      // These adapters intentionally load validated consumer configs or resolved tool entrypoints.
      files: ["quality/config.mjs", "check/tool-process.mjs", "scripts/check.mjs"],
      rules: { "import/no-dynamic-require": "off" },
    },
    {
      files: [
        "oxlint/core.mjs",
        "oxlint/react.mjs",
        "oxlint/playwright.mjs",
        "oxlint/anti-slop.mjs",
        "dependency-cruiser/runtime.cjs",
      ],
      rules: { "modularity/no-reexports": "off" },
    },
  ],
  ignorePatterns: ["**/*.d.{ts,mts,cts}"],
};
