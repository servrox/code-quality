import { z } from "zod";

/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {(Node | { type: "TSQualifiedName", left: ModuleNode } | { type: "TSExternalModuleReference" }) & { expression?: ModuleNode }} ModuleNode */

const transparent = new Set([
  "ChainExpression",
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSInstantiationExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/** @param {ModuleNode | null | undefined} node - Wrapped expression. @returns {ModuleNode | null | undefined} - The expression without transparent wrappers. */
export const unwrapExpression = (node) => {
  if (node && transparent.has(node.type)) {
    return unwrapExpression(node.expression);
  }

  return node;
};

/** @param {ModuleNode | null | undefined} expression - Export expression or import alias. @returns {ModuleNode | null | undefined} - Expression owning the accessed value. */
export const ownerExpression = (expression) => {
  const node = unwrapExpression(expression);

  if (node?.type === "MemberExpression") {
    return ownerExpression(node.object);
  }

  if (node?.type === "TSQualifiedName") {
    return ownerExpression(node.left);
  }

  return node;
};

/** @param {ModuleNode | undefined} expression - A CommonJS loader argument. */
export const isStaticModuleSpecifier = (expression) => {
  const node = unwrapExpression(expression);

  return (
    (node?.type === "Literal" && z.string().safeParse(node.value).success) ||
    (node?.type === "TemplateLiteral" && node.expressions.length === 0)
  );
};

/** @param {Node} name - The particular identifier introduced by a binding pattern. @param {Node} pattern - Declarator's entire binding pattern. */
export const hasBindingDefault = (name, pattern) => {
  for (
    let node = name;
    node !== undefined && node !== null && node !== pattern;
    node = node.parent
  ) {
    if (node.type === "AssignmentPattern") {
      return true;
    }
  }

  return false;
};
