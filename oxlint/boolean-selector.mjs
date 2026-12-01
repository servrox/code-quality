import { z } from "zod";

import { unwrapExpression } from "./modularity-expressions.mjs";
import { isFunction, visitModuleExports } from "./module-exports.mjs";

/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {import("eslint").Rule.RuleModule} RuleModule */
/** @typedef {import("./module-exports.mjs").FunctionNode} FunctionNode */
/** @typedef {Extract<Node, { type: "Identifier" }>} Identifier */

const booleanAnnotation = z.object({
  typeAnnotation: z.object({ typeAnnotation: z.object({ type: z.literal("TSBooleanKeyword") }) }),
});

/** @param {Node | null | undefined} input - Single-statement body or branch. @returns {Node | null | undefined} - Expression or complete if statement. */
const expressionOf = (input) => {
  const node = unwrapExpression(input);

  if (!node) {
    return null;
  }

  if (node.type === "BlockStatement") {
    return node.body.length === 1 ? expressionOf(node.body[0]) : null;
  }

  if (node.type === "ReturnStatement" || node.type === "AwaitExpression") {
    return expressionOf(node.argument);
  }

  return node.type === "ExpressionStatement" ? expressionOf(node.expression) : node;
};

/** @param {Node | null | undefined} node - Candidate boolean literal. */
const booleanLiteral = (node) => node?.type === "Literal" && [true, false].includes(node.value);

/** @param {Node} node - Comparison against a literal boolean. */
const comparedValue = (node) => {
  if (node.type !== "BinaryExpression" || !["===", "!==", "==", "!="].includes(node.operator)) {
    return null;
  }

  const left = unwrapExpression(node.left);
  const right = unwrapExpression(node.right);

  if (booleanLiteral(left)) {
    return right;
  }

  return booleanLiteral(right) ? left : null;
};

/** @param {Node | null | undefined} input - Explicit boolean selector. @returns {Identifier | null} - Selected parameter identifier. */
const selector = (input) => {
  const node = unwrapExpression(input);

  if (!node) {
    return null;
  }

  if (node.type === "Identifier") {
    return node;
  }

  if (node.type === "UnaryExpression" && node.operator === "!") {
    return selector(node.argument);
  }

  return selector(comparedValue(node));
};

/** @param {Node} parameter - Parameter declaration. */
const isBoolean = (parameter) => {
  const name = parameter.type === "AssignmentPattern" ? parameter.left : parameter;

  if (name.type !== "Identifier") {
    return false;
  }

  if (booleanAnnotation.safeParse(name).success) {
    return true;
  }

  const initial = parameter.type === "AssignmentPattern" ? unwrapExpression(parameter.right) : null;

  return booleanLiteral(initial);
};

/** @param {Node} node - Branch body. */
const isAction = (node) => ["CallExpression", "NewExpression"].includes(expressionOf(node)?.type);

/** @param {FunctionNode} node - Exported function. */
const decisionOf = (node) => {
  const decision = expressionOf(node.body);

  return (decision?.type === "IfStatement" || decision?.type === "ConditionalExpression") &&
    decision.alternate &&
    isAction(decision.consequent) &&
    isAction(decision.alternate)
    ? decision
    : null;
};

/** @type {RuleModule} */
const rule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      selector:
        "Boolean parameter '{{name}}' only selects between actions. Expose the operations explicitly or move this choice behind the module's interface.",
    },
  },
  create(context) {
    return visitModuleExports(context, (node) => {
      if (!isFunction(node)) {
        return;
      }

      const decision = decisionOf(node);
      const identifier = selector(decision?.test);

      if (!identifier) {
        return;
      }

      const parameter = node.params.find((item) => {
        const name = item.type === "AssignmentPattern" ? item.left : item;

        return name.type === "Identifier" && name.name === identifier.name && isBoolean(item);
      });

      const variable = context.sourceCode
        .getDeclaredVariables(node)
        .find((item) => item.references.some((reference) => reference.identifier === identifier));

      if (!variable) {
        return;
      }

      const reads = variable.references.filter((reference) => reference.isRead());

      if (
        parameter &&
        reads.length > 0 &&
        reads.every(
          (reference) =>
            reference.identifier.range[0] >= decision.test.range[0] &&
            reference.identifier.range[1] <= decision.test.range[1]
        )
      ) {
        context.report({ node: parameter, messageId: "selector", data: { name: identifier.name } });
      }
    });
  },
};

export default rule;
