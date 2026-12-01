import type { Node, RuleModule, SourceCode } from "./ast.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { isModuleExports } from "./module-exports.mjs";

const isFunctionBinding = (expression: Node | null): boolean => {
  const node = unwrapExpression(expression);

  return node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression";
};

const declaredFunctions = (node: Node | null): Node[] => {
  if (node?.type === "FunctionDeclaration") {
    return node.body === null ? [] : [node];
  }

  return node?.type === "VariableDeclaration"
    ? node.declarations.filter(({ init }) => isFunctionBinding(init))
    : [];
};

const commonJsFunctions = (
  statement: Extract<Node, { type: "ExpressionStatement" }>,
  source: SourceCode
): Node[] => {
  const node = statement.expression;

  return node.type === "AssignmentExpression" &&
    isModuleExports(node.left, source) &&
    isFunctionBinding(node.right)
    ? [statement]
    : [];
};

const topLevelFunctions = (node: Node, source: SourceCode): Node[] => {
  if (node.type === "ExportNamedDeclaration") {
    return declaredFunctions(node.declaration);
  }

  if (node.type === "ExportDefaultDeclaration") {
    return isFunctionBinding(node.declaration) ? [node] : declaredFunctions(node.declaration);
  }

  if (node.type === "TSExportAssignment") {
    return isFunctionBinding(node.expression) ? [node] : [];
  }

  if (node.type === "ExpressionStatement") {
    return commonJsFunctions(node, source);
  }

  return declaredFunctions(node);
};

const maxTopLevelFunctions: RuleModule = {
  meta: {
    schema: [],
    messages: { excess: "Maximum 8 top-level functions per file." },
  },
  create(context): ReturnType<RuleModule["create"]> {
    return {
      Program(node) {
        const functions = node.body.flatMap((statement) =>
          topLevelFunctions(statement, context.sourceCode)
        );

        for (const statement of functions.slice(8)) {
          context.report({ node: statement, messageId: "excess" });
        }
      },
    };
  },
};

export default maxTopLevelFunctions;
