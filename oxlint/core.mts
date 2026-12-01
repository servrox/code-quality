import type { OxlintConfig } from "oxlint";
import core from "ultracite/oxlint/core";

// promise-function-async already requires a function that returns a promise to be async.
// The base require-await rule then rejects that function unless it also contains await.
// return-await covers the async return. An async function with no promise and no await
// is left to review instead of keeping two rules that cannot both accept the same code.
//
// () => {} fails no-empty-function, () => { return; } fails no-useless-return, and
// () => undefined fails no-useless-undefined. An explicit undefined arrow is the form
// that can satisfy the other two, so arrow bodies may return undefined.
export default {
  ...core,
  rules: {
    ...core.rules,
    "require-await": "off",
    "unicorn/no-useless-undefined": [
      "error",
      { checkArguments: false, checkArrowFunctionBody: false },
    ],
  },
} satisfies OxlintConfig;
