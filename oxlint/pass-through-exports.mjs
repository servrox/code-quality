import { isForwarded, isValueDefinition } from "./modularity-bindings.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { isFunction, resolveLocalValue, visitModuleExports } from "./module-exports.mjs";

/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {import("eslint").Rule.RuleModule} RuleModule */
/** @typedef {import("eslint").Rule.RuleContext["sourceCode"]} SourceCode */
/** @typedef {import("./module-exports.mjs").FunctionNode} FunctionNode */

/** @param {Node} body - Function body. */
const functionResult = (body) => {
  if (body.type === "BlockStatement") {
    if (body.body.length !== 1 || body.body[0].type !== "ReturnStatement") {
      return null;
    }

    return body.body[0].argument;
  }

  return body;
};

/** @param {Node} node - Exported implementation. @returns {node is FunctionNode} - Ordinary synchronous callable interface. */
const isSynchronousFunction = (node) =>
  isFunction(node) &&
  node.async !== true &&
  node.generator !== true &&
  !("kind" in node.parent && ["get", "set"].includes(node.parent.kind));

/** @param {Node} node - Invocation receiver. @param {SourceCode} source - Lint source. */
const isNamespaceReceiver = (node, source) => {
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

/** @param {Node} node - Invoked callee. @param {SourceCode} source - Lint source. */
const isInvocationAdapter = (node, source) => {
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

/** @param {FunctionNode} node - Exported implementation. @param {SourceCode} source - Lint source. */
const forwardedCall = (node, source) => {
  const call = unwrapExpression(functionResult(node.body));

  return call?.type === "CallExpression" &&
    !call.optional &&
    !isInvocationAdapter(call.callee, source)
    ? call
    : null;
};

/** @param {FunctionNode} node - Exported implementation. */
const runtimeParameters = (node) => {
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

/** @param {Node} parameter - Function parameter. @param {Node} argument - Forwarded argument. */
const sameArgument = (parameter, argument) => {
  if (parameter.type === "RestElement" && argument.type === "SpreadElement") {
    return sameArgument(parameter.argument, argument.argument);
  }

  const value = unwrapExpression(argument);

  return (
    parameter.type === "Identifier" && value?.type === "Identifier" && parameter.name === value.name
  );
};

/** @param {Node} node - Call target. @returns {boolean} - Whether the callee has no dynamic access or optional receiver. */
const staticCallee = (node) => {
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

/** @type {RuleModule} */
const rule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      passThrough:
        "This exported function only forwards to another module. Remove the forwarding layer or declare an intentional public adapter with an exact-file override.",
    },
  },
  create(context) {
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
