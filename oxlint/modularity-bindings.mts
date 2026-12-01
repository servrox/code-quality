import type { Definition, Node, Reference, SourceCode } from "./ast.mjs";
import {
  hasBindingDefault,
  isStaticModuleSpecifier,
  ownerExpression,
  unwrapExpression,
} from "./modularity-expressions.mjs";

const referenceFor = (node: Node | null | undefined, source: SourceCode) => {
  if (node?.type !== "Identifier") {
    return null;
  }

  return source.getScope(node).references.find(({ identifier }) => identifier === node);
};

export const isValueDefinition = (definition: Definition): boolean => {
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

export const isGlobalReference = (
  node: Node | null | undefined,
  name: string,
  source: SourceCode
): boolean =>
  node?.type === "Identifier" &&
  node.name === name &&
  !(referenceFor(node, source)?.resolved?.defs ?? []).some((definition) => {
    if (!isValueDefinition(definition)) {
      return false;
    }

    const declaration = definition.type === "Variable" ? definition.parent : definition.node;

    if (!("declare" in declaration) || declaration.declare !== true) {
      return true;
    }

    // Exported ambient variables become namespace/CommonJS property accesses.
    // Ambient classes, functions and namespaces still leave global references in emitted code.
    return definition.type === "Variable" && declaration.parent?.type === "ExportNamedDeclaration";
  });

const comesFromRequire = (expression: Node | null | undefined, source: SourceCode) => {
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

const isForwardedDefinition = (
  definition: Definition,
  source: SourceCode,
  seen: Set<Reference>
): boolean => {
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

const forwardsModule = (
  definitions: Definition[],
  source: SourceCode,
  seen: Set<Reference>
): boolean =>
  definitions.length > 0 && definitions.every((item) => isForwardedDefinition(item, source, seen));

const isForwardedReference = (
  reference: Reference,
  source: SourceCode,
  seen: Set<Reference>
): boolean => {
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

export const isForwarded = (
  expression: Node | null | undefined,
  source: SourceCode,
  seen = new Set<Reference>()
): boolean => {
  const node = ownerExpression(expression);

  if (node?.type === "TSExternalModuleReference") {
    return true;
  }

  const reference = referenceFor(node, source);

  if (reference && seen.has(reference)) {
    return false;
  }

  return reference === undefined || reference === null
    ? comesFromRequire(node, source)
    : isForwardedReference(reference, source, seen);
};
