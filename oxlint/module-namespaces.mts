import type { Node } from "./ast.mjs";

const publicValues = (node: Node): Node[] => {
  if (node.type !== "ExportNamedDeclaration" || node.source || node.exportKind === "type") {
    return [];
  }

  if (node.declaration?.type === "VariableDeclaration") {
    return node.declaration.declarations
      .filter(({ id }) => id.type === "Identifier")
      .flatMap(({ init }) => (init ? [init] : []));
  }

  return node.declaration
    ? [node.declaration]
    : node.specifiers
        .filter((specifier) => !("exportKind" in specifier) || specifier.exportKind !== "type")
        .map(({ local }) => local);
};

export const namespaceValues = (node: Node): Node[] | null => {
  if (node.type !== "TSModuleDeclaration") {
    return null;
  }

  if (node.declare || !node.body) {
    return [];
  }

  return node.body.type === "TSModuleDeclaration"
    ? namespaceValues(node.body)
    : node.body.body.flatMap(publicValues);
};
