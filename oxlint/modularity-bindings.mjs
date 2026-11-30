import { z } from "zod";

/** @typedef {import("eslint").Rule.RuleContext["sourceCode"]} SourceCode */
/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {import("eslint").Scope.Reference} Reference */
/** @typedef {import("eslint").Scope.Definition} Definition */

const transparent = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSInstantiationExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/** @param {Node | null | undefined} node - Candidate reference. @param {SourceCode} source - Current lint source. */
const referenceFor = (node, source) => {
  if (node?.type !== "Identifier") {
    return null;
  }

  return source.getScope(node).references.find(({ identifier }) => identifier === node);
};

/** @param {Node} node - A call to the CommonJS loader. @param {SourceCode} source - Current lint source. */
const isGlobalRequire = (node, source) =>
  node.type === "Identifier" &&
  node.name === "require" &&
  (referenceFor(node, source)?.resolved?.defs.length ?? 0) === 0;

/** @param {Node | null | undefined} node - Forwarded expression. @param {SourceCode} source - Current lint source. @returns {boolean} - Whether the expression reads a required module. */
const comesFromRequire = (node, source) => {
  if (node?.type === "MemberExpression") {
    return comesFromRequire(node.object, source);
  }

  if (node?.type !== "CallExpression" || !isGlobalRequire(node.callee, source)) {
    return false;
  }

  const [specifier] = node.arguments;

  return specifier?.type === "Literal" && z.string().safeParse(specifier.value).success;
};

/** @param {Definition} definition - Scope definition. @param {SourceCode} source - Current lint source. */
const isForwardedDefinition = (definition, source) =>
  definition.type === "ImportBinding" ||
  (definition.type === "Variable" &&
    definition.parent.kind === "const" &&
    comesFromRequire(definition.node.init, source));

/** @param {Definition[]} definitions - Bindings in one namespace. @param {SourceCode} source - Current lint source. */
const forwardsModule = (definitions, source) =>
  definitions.length > 0 && definitions.every((item) => isForwardedDefinition(item, source));

/** @param {Reference} reference - Export binding reference. @param {SourceCode} source - Current lint source. */
const isForwardedReference = (reference, source) => {
  const definitions = reference.resolved?.defs ?? [];

  const types = definitions.filter(
    (item) => "isTypeDefinition" in item && item.isTypeDefinition === true
  );

  const values = definitions.filter(
    (item) => !("isVariableDefinition" in item) || item.isVariableDefinition === true
  );

  const isType = "isTypeReference" in reference && reference.isTypeReference === true;
  const isValue = !("isValueReference" in reference) || reference.isValueReference === true;

  return (isType && forwardsModule(types, source)) || (isValue && forwardsModule(values, source));
};

/** @param {(Node & { expression?: Node }) | null | undefined} node - Export operand. @param {SourceCode} source - Current lint source. @returns {boolean} - Whether the operand forwards another module. */
export const isForwarded = (node, source) => {
  if (node && transparent.has(node.type)) {
    return isForwarded(node.expression, source);
  }

  if (node?.type === "MemberExpression") {
    return isForwarded(node.object, source);
  }

  const reference = referenceFor(node, source);

  return (reference ?? null) === null
    ? comesFromRequire(node, source)
    : isForwardedReference(reference, source);
};
