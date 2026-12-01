/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {{ type: "TSModuleDeclaration", declare?: boolean, body?: Namespace | { type: "TSModuleBlock", body: Node[] } }} Namespace */

/** @param {Node} node - Declaration inside a namespace. @returns {Node[]} - Values explicitly exported from that namespace. */
const publicValues = (node) => {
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

/** @param {Node | Namespace} node - Potential public namespace. @returns {Node[] | null} - Public values, or null for a non-namespace. */
export const namespaceValues = (node) => {
  if (node.type !== "TSModuleDeclaration") {
    return null;
  }

  if (node.declare === true || !node.body) {
    return [];
  }

  return node.body.type === "TSModuleDeclaration"
    ? namespaceValues(node.body)
    : node.body.body.flatMap(publicValues);
};
