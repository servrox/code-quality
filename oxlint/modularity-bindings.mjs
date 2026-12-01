import {
  hasBindingDefault,
  isStaticModuleSpecifier,
  ownerExpression,
  unwrapExpression,
} from "./modularity-expressions.mjs";

/** @typedef {import("eslint").Rule.RuleContext["sourceCode"]} SourceCode */
/** @typedef {import("eslint").Scope.Reference} Reference */
/** @typedef {import("eslint").Scope.Definition} Definition */
/** @typedef {import("./modularity-expressions.mjs").ModuleNode} ModuleNode */
/** @typedef {Definition | { type: "ImportBinding", node: { type: "TSImportEqualsDeclaration", moduleReference: ModuleNode } }} ModuleDefinition */

/** @param {ModuleNode | null | undefined} node - Candidate reference. @param {SourceCode} source - Current lint source. */
const referenceFor = (node, source) => {
  if (node?.type !== "Identifier") {
    return null;
  }

  return source.getScope(node).references.find(({ identifier }) => identifier === node);
};

/** @param {Definition} definition - Scope definition. */
export const isValueDefinition = (definition) => {
  if ("isVariableDefinition" in definition && definition.isVariableDefinition !== true) {
    return false;
  }

  if (definition.type !== "ImportBinding") {
    return true;
  }

  return [definition.node, definition.parent].every(
    (node) =>
      node === null || node === undefined || !("importKind" in node) || node.importKind !== "type"
  );
};

/** @param {ModuleNode | null | undefined} node - Candidate global reference. @param {string} name - Expected global name. @param {SourceCode} source - Current lint source. */
export const isGlobalReference = (node, name, source) =>
  node?.type === "Identifier" &&
  node.name === name &&
  !(referenceFor(node, source)?.resolved?.defs ?? []).some(isValueDefinition);

/** @param {ModuleNode | null | undefined} expression - Forwarded expression. @param {SourceCode} source - Current lint source. */
const comesFromRequire = (expression, source) => {
  const node = ownerExpression(expression);

  if (
    node?.type !== "CallExpression" ||
    !isGlobalReference(unwrapExpression(node.callee), "require", source)
  ) {
    return false;
  }

  const [specifier] = node.arguments;

  return isStaticModuleSpecifier(specifier);
};

/** @param {ModuleDefinition} definition - Scope definition. @param {SourceCode} source - Current lint source. @param {Set<Reference>} seen - Alias references already visited. @returns {boolean} - Whether the definition forwards an external module. */
const isForwardedDefinition = (definition, source, seen) => {
  if (definition.type === "ImportBinding") {
    return (
      definition.node.type !== "TSImportEqualsDeclaration" ||
      isForwarded(definition.node.moduleReference, source, seen)
    );
  }

  return (
    definition.type === "Variable" &&
    definition.parent.kind === "const" &&
    !hasBindingDefault(definition.name, definition.node.id) &&
    isForwarded(definition.node.init, source, seen)
  );
};

/** @param {Definition[]} definitions - Bindings in one namespace. @param {SourceCode} source - Current lint source. @param {Set<Reference>} seen - Alias references already visited. @returns {boolean} - Whether all bindings forward an external module. */
const forwardsModule = (definitions, source, seen) =>
  definitions.length > 0 && definitions.every((item) => isForwardedDefinition(item, source, seen));

/** @param {Reference} reference - Export binding reference. @param {SourceCode} source - Current lint source. @param {Set<Reference>} seen - Alias references already visited. @returns {boolean} - Whether the referenced namespace forwards an external module. */
const isForwardedReference = (reference, source, seen) => {
  const visited = new Set(seen).add(reference);
  const definitions = reference.resolved?.defs ?? [];

  const types = definitions.filter(
    (item) => "isTypeDefinition" in item && item.isTypeDefinition === true
  );

  const values = definitions.filter(isValueDefinition);

  const isType = "isTypeReference" in reference && reference.isTypeReference === true;
  const isValue = !("isValueReference" in reference) || reference.isValueReference === true;

  return (
    (isType && forwardsModule(types, source, visited)) ||
    (isValue && forwardsModule(values, source, visited))
  );
};

/** @param {ModuleNode | null | undefined} expression - Export operand. @param {SourceCode} source - Current lint source. @param {Set<Reference>} seen - Alias references already visited. @returns {boolean} - Whether the operand forwards another module. */
export const isForwarded = (expression, source, seen = new Set()) => {
  const node = ownerExpression(expression);

  if (node?.type === "TSExternalModuleReference") {
    return true;
  }

  const reference = referenceFor(node, source);

  if (reference && seen.has(reference)) {
    return false;
  }

  return (reference ?? null) === null
    ? comesFromRequire(node, source)
    : isForwardedReference(reference, source, seen);
};
