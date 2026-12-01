import { isGlobalReference, isValueDefinition } from "./modularity-bindings.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { namespaceValues } from "./module-namespaces.mjs";

/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {import("eslint").Rule.RuleContext} Context */
/** @typedef {Context["sourceCode"]} SourceCode */
/** @typedef {import("eslint").Scope.Definition} Definition */
/** @typedef {Extract<Node, {type: "ArrowFunctionExpression" | "FunctionExpression" | "FunctionDeclaration"}>} FunctionNode */
/** @typedef {Node & { key?: Node, value?: Node | null, accessibility?: string | null, kind?: string }} Member */

/** @param {Node} node - Runtime implementation. @returns {node is FunctionNode} - Whether this is a function implementation. */
export const isFunction = (node) =>
  node.type === "ArrowFunctionExpression" ||
  node.type === "FunctionExpression" ||
  node.type === "FunctionDeclaration";

/** @param {Node} node - Assignment target. @param {SourceCode} source - Current lint source. */
export const isModuleExports = (node, source) => {
  const target = unwrapExpression(node);

  if (target?.type !== "MemberExpression") {
    return false;
  }

  const property = unwrapExpression(target.property);

  if (!property) {
    return false;
  }

  const matches = target.computed
    ? property.type === "Literal" && property.value === "exports"
    : property.type === "Identifier" && property.name === "exports";

  return isGlobalReference(unwrapExpression(target.object), "module", source) && matches;
};

/** @param {Definition} definition - Local binding. */
const definitionValue = (definition) => {
  if (["FunctionName", "ClassName", "TSModuleName"].includes(definition.type)) {
    return "body" in definition.node &&
      definition.node.body !== undefined &&
      definition.node.body !== null
      ? definition.node
      : null;
  }

  return definition.type === "Variable" &&
    definition.parent.kind === "const" &&
    definition.node.id.type === "Identifier"
    ? definition.node.init
    : null;
};

/** @param {Node | null | undefined} expression - Export operand. @param {SourceCode} source - Lint source. @param {Set<Node>} seen - Alias cycle guard. @returns {Node | null | undefined} - Locally owned implementation. */
export const resolveLocalValue = (expression, source, seen = new Set()) => {
  const node = unwrapExpression(expression);

  if (node?.type !== "Identifier" || seen.has(node)) {
    return node;
  }

  const definitions = localDefinitions(node, source);
  const definition = definitions.find((item) => item.type !== "TSModuleName") ?? definitions[0];
  const value = definition === undefined ? null : definitionValue(definition);

  return value ? resolveLocalValue(value, source, new Set(seen).add(node)) : node;
};

/** @param {Node} node - Identifier reference. @param {SourceCode} source - Lint source. */
const localDefinitions = (node, source) => {
  const reference = source.getScope(node).references.find(({ identifier }) => identifier === node);
  const binding = reference?.resolved;

  if (!binding || binding.references.some((item) => item.isWrite() && item.init !== true)) {
    return [];
  }

  const definitions = binding.defs
    .filter(isValueDefinition)
    .filter((item) => definitionValue(item) !== null);

  return definitions.filter((item) => item.type !== "TSModuleName").length <= 1 ? definitions : [];
};

/** @param {Node} node - Exported container. @returns {Node[]} - Public member values with statically visible implementations. */
const memberValues = (node) => {
  const namespace = namespaceValues(node);

  if (namespace) {
    return namespace;
  }

  if (node.type === "ObjectExpression") {
    return node.properties
      .filter((property) => property.type === "Property")
      .map(({ value }) => value);
  }

  if (node.type !== "ClassDeclaration" && node.type !== "ClassExpression") {
    return [];
  }

  /** @type {Member[]} */
  const members = node.body.body;

  return members
    .filter(
      (member) =>
        member.type !== "StaticBlock" &&
        member.kind !== "constructor" &&
        member.key?.type !== "PrivateIdentifier" &&
        member.accessibility !== "private" &&
        member.accessibility !== "protected" &&
        member.value !== undefined &&
        member.value !== null
    )
    .flatMap(({ value }) => (value !== undefined && value !== null ? [value] : []));
};

/** @param {Node} node - Export declaration or specifier. */
const isTypeExport = (node) => "exportKind" in node && node.exportKind === "type";

/** Visit statically visible public implementations, once per node, without following imports or factories.
 * @param {Context} context - Lint context.
 * @param {(node: Node) => void} visit - Inspect an exported value.
 * @returns {import("eslint").Rule.RuleListener} - Export visitors.
 */
export const visitModuleExports = (context, visit) => {
  const visited = new Set();

  /** @param {Node | null | undefined} expression - Public value or immutable local alias. */
  const collect = (expression) => {
    const value = unwrapExpression(expression);

    if (!value || visited.has(value)) {
      return;
    }

    visited.add(value);

    if (value.type === "Identifier") {
      for (const definition of localDefinitions(value, context.sourceCode)) {
        collect(definitionValue(definition));
      }

      return;
    }

    visit(value);

    for (const member of memberValues(value)) {
      collect(member);
    }
  };

  return {
    ExportNamedDeclaration(node) {
      if (node.parent.type !== "Program" || node.source || isTypeExport(node)) {
        return;
      }

      if (node.declaration?.type === "VariableDeclaration") {
        for (const { init } of node.declaration.declarations.filter(
          ({ id }) => id.type === "Identifier"
        )) {
          collect(init);
        }
      } else {
        collect(node.declaration);
      }

      for (const { local } of node.specifiers.filter((specifier) => !isTypeExport(specifier))) {
        collect(local);
      }
    },
    ExportDefaultDeclaration(node) {
      collect(node.declaration);
    },
    /** @param {Node & { expression: Node }} node - TypeScript CommonJS export. */
    TSExportAssignment(node) {
      collect(node.expression);
    },
    AssignmentExpression(node) {
      if (isModuleExports(node.left, context.sourceCode)) {
        collect(node.right);
      }
    },
  };
};
