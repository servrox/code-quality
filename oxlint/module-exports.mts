import type { Definition, Node, RuleModule, SourceCode } from "./ast.mjs";
import { isGlobalReference, isValueDefinition } from "./modularity-bindings.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { namespaceValues } from "./module-namespaces.mjs";

type Context = Parameters<RuleModule["create"]>[0];

type Listener = ReturnType<RuleModule["create"]>;

type Member = Node & {
  key?: Node;
  value?: Node | null;
  accessibility?: string | null;
  kind?: string;
};

export type FunctionNode = Extract<
  Node,
  {
    type:
      | "ArrowFunctionExpression"
      | "FunctionExpression"
      | "FunctionDeclaration"
      | "TSDeclareFunction"
      | "TSEmptyBodyFunctionExpression";
  }
> & { type: "ArrowFunctionExpression" | "FunctionExpression" | "FunctionDeclaration"; body: Node };

export const isFunction = (node: Node): node is FunctionNode =>
  (node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "FunctionDeclaration") &&
  node.body !== null;

export const isModuleExports = (node: Node, source: SourceCode): boolean => {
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

const definitionValue = (definition: Definition) => {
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

export const resolveLocalValue = (
  expression: Node | null | undefined,
  source: SourceCode,
  seen = new Set<Node>()
): Node | null | undefined => {
  const node = unwrapExpression(expression);

  if (node?.type !== "Identifier" || seen.has(node)) {
    return node;
  }

  const definitions = localDefinitions(node, source);
  const definition = definitions.find((item) => item.type !== "TSModuleName") ?? definitions[0];
  const value = definition === undefined ? null : definitionValue(definition);

  return value ? resolveLocalValue(value, source, new Set(seen).add(node)) : node;
};

const localDefinitions = (node: Node, source: SourceCode) => {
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

const memberValues = (node: Node): Node[] => {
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

  const members: Member[] = node.body.body;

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

const isTypeExport = (node: Node) => "exportKind" in node && node.exportKind === "type";

export const visitModuleExports = (context: Context, visit: (node: Node) => void): Listener => {
  const visited = new Set<Node>();

  const collect = (expression: Node | null | undefined) => {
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
