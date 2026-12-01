import type { OxlintConfig } from "oxlint";
import antiSlop from "ultracite/oxlint/anti-slop";

// Separate lint passes cannot inherit Anti-Slop's overrides from each other.
// Apply this configuration after Core when Anti-Slop runs in another pass.
export const coreCompatibility = {
  rules: {
    "typescript/consistent-indexed-object-style": "off",
    "unicorn/no-immediate-mutation": "off",
    "unicorn/prefer-reflect-apply": "off",
  },
} satisfies OxlintConfig;

export default antiSlop;
