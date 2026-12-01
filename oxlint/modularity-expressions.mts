import { z } from "zod";

import type { Node } from "./ast.mjs";

type TransparentExpression = Extract<
  Node,
  {
    type:
      | "ChainExpression"
      | "ParenthesizedExpression"
      | "TSAsExpression"
      | "TSInstantiationExpression"
      | "TSNonNullExpression"
      | "TSSatisfiesExpression"
      | "TSTypeAssertion";
  }
>;

const transparent: ReadonlySet<string> = new Set<TransparentExpression["type"]>([
  "ChainExpression",
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSInstantiationExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

const isTransparent = (node: Node): node is TransparentExpression => transparent.has(node.type);

export const unwrapExpression = (node: Node | null | undefined): Node | null | undefined => {
  if (node && isTransparent(node)) {
    return unwrapExpression(node.expression);
  }

  return node;
};

export const ownerExpression = (expression: Node | null | undefined): Node | null | undefined => {
  const node = unwrapExpression(expression);

  if (node?.type === "MemberExpression") {
    return ownerExpression(node.object);
  }

  if (node?.type === "TSQualifiedName") {
    return ownerExpression(node.left);
  }

  return node;
};

export const isStaticModuleSpecifier = (expression: Node | undefined): boolean => {
  const node = unwrapExpression(expression);

  return (
    (node?.type === "Literal" && z.string().safeParse(node.value).success) ||
    (node?.type === "TemplateLiteral" && node.expressions.length === 0)
  );
};

export const hasBindingDefault = (name: Node, pattern: Node): boolean => {
  for (
    let node: Node | null | undefined = name;
    node !== undefined && node !== null && node !== pattern;
    node = node.parent
  ) {
    if (node.type === "AssignmentPattern") {
      return true;
    }
  }

  return false;
};
