import type { Node, RuleModule, SourceCode } from "./ast.mjs";
import { isModuleExports } from "./module-exports.mjs";

const isFunctionExpression = (node: Node): boolean =>
  node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";

const isFunctionBinding = (node: Node | null): boolean => {
  if (!node) {
    return false;
  }

  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression"
  ) {
    return isFunctionExpression(node.expression);
  }

  return isFunctionExpression(node);
};

const isFunctionDeclaration = (node: Node | null): boolean => {
  if (node?.type === "FunctionDeclaration") {
    return node.body !== null;
  }

  return (
    node?.type === "VariableDeclaration" &&
    node.declarations.some(({ init }) => isFunctionBinding(init))
  );
};

const isTopLevelFunction = (node: Node, source: SourceCode): boolean => {
  if (node.type === "ExportNamedDeclaration") {
    return isFunctionDeclaration(node.declaration);
  }

  if (node.type === "ExportDefaultDeclaration") {
    return isFunctionDeclaration(node.declaration) || isFunctionBinding(node.declaration);
  }

  if (node.type === "TSExportAssignment") {
    return isFunctionExpression(node.expression);
  }

  if (node.type === "ExpressionStatement" && node.expression.type === "AssignmentExpression") {
    return (
      isModuleExports(node.expression.left, source) && isFunctionExpression(node.expression.right)
    );
  }

  return isFunctionDeclaration(node);
};

const maxTopLevelFunctions: RuleModule = {
  meta: {
    schema: [],
    messages: { excess: "Maximum 8 top-level functions per file." },
  },
  create(context): ReturnType<RuleModule["create"]> {
    return {
      Program(node) {
        const functions = node.body.filter((statement) =>
          isTopLevelFunction(statement, context.sourceCode)
        );

        for (const statement of functions.slice(8)) {
          context.report({ node: statement, messageId: "excess" });
        }
      },
    };
  },
};

export default maxTopLevelFunctions;
