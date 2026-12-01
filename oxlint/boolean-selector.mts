import { z } from "zod";

import type { Node, RuleModule } from "./ast.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import type { FunctionNode } from "./module-exports.mjs";
import { isFunction, visitModuleExports } from "./module-exports.mjs";

type Identifier = Extract<
  Node,
  {
    type: "Identifier";
  }
>;

const booleanAnnotation = z.object({
  typeAnnotation: z.object({ typeAnnotation: z.object({ type: z.literal("TSBooleanKeyword") }) }),
});

const expressionOf = (input: Node | null | undefined): Node | null | undefined => {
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

const booleanLiteral = (node: Node | null | undefined) =>
  node?.type === "Literal" && (node.value === true || node.value === false);

const sourceRange = (node: Node): [number, number] => node.range ?? [node.start, node.end];

const comparedValue = (node: Node) => {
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

const selector = (input: Node | null | undefined): Identifier | null => {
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

const isBoolean = (parameter: Node) => {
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

const isAction = (node: Node) => {
  const expression = expressionOf(node);

  return expression?.type === "CallExpression" || expression?.type === "NewExpression";
};

const decisionOf = (node: FunctionNode) => {
  const decision = expressionOf(node.body);

  return (decision?.type === "IfStatement" || decision?.type === "ConditionalExpression") &&
    decision.alternate &&
    isAction(decision.consequent) &&
    isAction(decision.alternate)
    ? decision
    : null;
};

const rule: RuleModule = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      selector:
        "Boolean parameter '{{name}}' only selects between actions. Expose the operations explicitly or move this choice behind the module's interface.",
    },
  },
  create(context): ReturnType<RuleModule["create"]> {
    return visitModuleExports(context, (node) => {
      if (!isFunction(node)) {
        return;
      }

      const decision = decisionOf(node);

      if (!decision) {
        return;
      }

      const identifier = selector(decision.test);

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
      const [start, end] = sourceRange(decision.test);

      if (
        parameter &&
        reads.length > 0 &&
        reads.every(
          (reference) =>
            sourceRange(reference.identifier)[0] >= start &&
            sourceRange(reference.identifier)[1] <= end
        )
      ) {
        context.report({ node: parameter, messageId: "selector", data: { name: identifier.name } });
      }
    });
  },
};

export default rule;
