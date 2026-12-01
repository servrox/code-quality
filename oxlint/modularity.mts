import { fileURLToPath } from "node:url";

import type { OxlintConfig } from "oxlint";

const functionTypes = "/^(ArrowFunctionExpression|FunctionExpression)$/";

const functionBinding =
  `:matches(` +
  `VariableDeclarator[init.type=${functionTypes}],` +
  `VariableDeclarator[init.type=/^(TSAsExpression|TSSatisfiesExpression|TSNonNullExpression)$/]` +
  `[init.expression.type=${functionTypes}])`;

const leafBindings =
  ':matches(Property[value.type="Identifier"],Property[value.type="AssignmentPattern"][value.left.type="Identifier"],ArrayPattern > Identifier,ArrayPattern > AssignmentPattern[left.type="Identifier"],RestElement[argument.type="Identifier"])';

export const functionRestrictions = [
  {
    selector:
      `Program > VariableDeclaration[declarations.length>1]:has(> ${functionBinding}) > VariableDeclarator,` +
      `Program > ExportNamedDeclaration > VariableDeclaration[declarations.length>1]:has(> ${functionBinding}) > VariableDeclarator`,
    message: "Declare module-level function bindings separately.",
  },
];

export const exportRestrictions = [
  {
    selector:
      "Program > ExportNamedDeclaration[specifiers.length>1] > ExportSpecifier," +
      "Program > ExportNamedDeclaration > VariableDeclaration[declarations.length>1] > VariableDeclarator",
    message: "Export one symbol per statement outside explicit package entrypoints.",
  },
  {
    selector: `Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > :matches(ObjectPattern,ArrayPattern) ${leafBindings}`,
    message: "Export named bindings individually.",
  },
  {
    selector: "Program > ExportAllDeclaration:not([exported])",
    message: "Wildcard exports are restricted to explicit package entrypoints.",
  },
];

export default {
  jsPlugins: [
    {
      name: "modularity",
      specifier: fileURLToPath(new URL("modularity-plugin.mjs", import.meta.url)),
    },
    { name: "eslint-js", specifier: fileURLToPath(import.meta.resolve("oxlint-plugin-eslint")) },
  ],
  rules: {
    "modularity/no-reexports": "error",
    "modularity/no-pass-through-exports": "error",
    "modularity/no-boolean-selector": "error",
    "modularity/max-exports": "error",
    "modularity/no-uncountable-exports": "error",
    "modularity/max-top-level-functions": "error",
    "modularity/max-public-methods": ["error", { max: 5 }],
    "max-lines": ["error", { max: 300, skipBlankLines: false, skipComments: false }],
    "eslint-js/no-restricted-syntax": ["error", ...functionRestrictions, ...exportRestrictions],
  },
  overrides: [
    {
      files: ["**/*.{test,spec}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}"],
      rules: { "max-lines": ["error", { max: 500, skipBlankLines: false, skipComments: false }] },
    },
  ],
} satisfies OxlintConfig;
