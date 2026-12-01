import type { Node, RuleModule, SourceCode } from "./ast.mjs";
import { isGlobalReference } from "./modularity-bindings.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { isModuleExports } from "./module-exports.mjs";

const isCommonJsTarget = (node: Node | undefined, source: SourceCode): boolean => {
  const target = unwrapExpression(node);

  return (
    target !== null &&
    target !== undefined &&
    (isGlobalReference(target, "exports", source) || isModuleExports(target, source))
  );
};

const mutationMethod = (callee: Extract<Node, { type: "MemberExpression" }>): string => {
  const property = unwrapExpression(callee.property);

  const method = callee.computed
    ? property?.type === "Literal" && property.value
    : property?.type === "Identifier" && property.name;

  return String(method);
};

const isMutationHelper = (expression: Node, source: SourceCode): boolean => {
  const callee = unwrapExpression(expression);

  if (callee?.type !== "MemberExpression") {
    return false;
  }

  const method = mutationMethod(callee);
  const object = unwrapExpression(callee.object);

  return (
    (isGlobalReference(object, "Object", source) &&
      ["assign", "defineProperty", "defineProperties"].includes(method)) ||
    (isGlobalReference(object, "Reflect", source) && ["set", "defineProperty"].includes(method))
  );
};

const commonJsExports: RuleModule = {
  meta: {
    schema: [],
    messages: {
      spread: "Export CommonJS properties explicitly so the export budget is checkable.",
      incremental: "Declare CommonJS exports in one explicit export object.",
      indirect: "Export an inline CommonJS object or function so its public surface is checkable.",
      mutation: "Declare CommonJS exports explicitly instead of using mutation helpers.",
    },
  },
  create(context): ReturnType<RuleModule["create"]> {
    const reportUncountable = (expression: Node, assignment: Node) => {
      const value = unwrapExpression(expression);
      const type = value?.type;

      if (value?.type === "ObjectExpression") {
        for (const property of value.properties) {
          if (property.type === "SpreadElement") {
            context.report({ node: property, messageId: "spread" });
          }
        }
      } else if (type !== "ArrowFunctionExpression" && type !== "FunctionExpression") {
        context.report({ node: assignment, messageId: "indirect" });
      }
    };

    return {
      TSExportAssignment(node) {
        reportUncountable(node.expression, node);
      },
      AssignmentExpression(node) {
        if (isModuleExports(node.left, context.sourceCode)) {
          reportUncountable(node.right, node);
        }

        const target = unwrapExpression(node.left);

        if (
          target?.type === "MemberExpression" &&
          isCommonJsTarget(target.object, context.sourceCode)
        ) {
          context.report({ node, messageId: "incremental" });
        }
      },
      CallExpression(node) {
        if (
          isMutationHelper(node.callee, context.sourceCode) &&
          isCommonJsTarget(node.arguments[0], context.sourceCode)
        ) {
          context.report({ node, messageId: "mutation" });
        }
      },
    };
  },
};

export default commonJsExports;
