import type { Node, RuleModule, SourceCode } from "./ast.mjs";
import { isForwarded, isValueDefinition } from "./modularity-bindings.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import type { FunctionNode } from "./module-exports.mjs";
import { isFunction, resolveLocalValue, visitModuleExports } from "./module-exports.mjs";

const functionResult = (body: Node) => {
  if (body.type === "BlockStatement") {
    if (body.body.length !== 1 || body.body[0].type !== "ReturnStatement") {
      return null;
    }

    return body.body[0].argument;
  }

  return body;
};

const isSynchronousFunction = (node: Node): node is FunctionNode =>
  isFunction(node) &&
  !node.async &&
  !node.generator &&
  !(node.parent && "kind" in node.parent && ["get", "set"].includes(node.parent.kind));

const isNamespaceReceiver = (node: Node, source: SourceCode) => {
  const value = resolveLocalValue(node, source);

  if (value?.type !== "Identifier") {
    return false;
  }

  const reference = source
    .getScope(value)
    .references.find(({ identifier }) => identifier === value);

  return (reference?.resolved?.defs ?? [])
    .filter(isValueDefinition)
    .some(
      (definition) =>
        definition.type === "ImportBinding" && definition.node.type === "ImportNamespaceSpecifier"
    );
};

const isInvocationAdapter = (node: Node, source: SourceCode) => {
  const callee = unwrapExpression(node);

  if (callee?.type !== "MemberExpression") {
    return false;
  }

  const property = unwrapExpression(callee.property);

  if (!property) {
    return false;
  }

  const name = callee.computed
    ? property.type === "Literal" && property.value
    : property.type === "Identifier" && property.name;

  return (
    ["bind", "apply", "call"].some((adapter) => name === adapter) &&
    !isNamespaceReceiver(callee.object, source)
  );
};

const forwardedCall = (node: FunctionNode, source: SourceCode) => {
  const call = unwrapExpression(functionResult(node.body));

  return call?.type === "CallExpression" &&
    !call.optional &&
    !isInvocationAdapter(call.callee, source)
    ? call
    : null;
};

const runtimeParameters = (node: FunctionNode) => {
  const [first] = node.params;

  if (
    first?.type === "Identifier" &&
    first.name === "this" &&
    "typeAnnotation" in first &&
    first.typeAnnotation !== null &&
    first.typeAnnotation !== undefined
  ) {
    return node.params.slice(1);
  }

  return node.params;
};

const sameArgument = (parameter: Node, argument: Node): boolean => {
  if (parameter.type === "RestElement" && argument.type === "SpreadElement") {
    return sameArgument(parameter.argument, argument.argument);
  }

  const value = unwrapExpression(argument);

  return (
    parameter.type === "Identifier" && value?.type === "Identifier" && parameter.name === value.name
  );
};

const staticCallee = (node: Node): boolean => {
  const callee = unwrapExpression(node);

  if (callee?.type === "Identifier") {
    return true;
  }

  return (
    callee?.type === "MemberExpression" &&
    !callee.optional &&
    (!callee.computed || callee.property.type === "Literal") &&
    staticCallee(callee.object)
  );
};

const rule: RuleModule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      passThrough:
        "This exported function only forwards to another module. Remove the forwarding layer or declare an intentional public adapter with an exact-file override.",
    },
  },
  create(context): ReturnType<RuleModule["create"]> {
    return visitModuleExports(context, (node) => {
      if (!isSynchronousFunction(node)) {
        return;
      }

      const call = forwardedCall(node, context.sourceCode);
      const parameters = runtimeParameters(node);

      if (
        call &&
        staticCallee(call.callee) &&
        isForwarded(call.callee, context.sourceCode) &&
        parameters.length === call.arguments.length &&
        parameters.every((parameter, index) => sameArgument(parameter, call.arguments[index]))
      ) {
        context.report({ node, messageId: "passThrough" });
      }
    });
  },
};

export default rule;
