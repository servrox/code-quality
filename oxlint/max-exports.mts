import { z } from "zod";

import type { Node, RuleModule } from "./ast.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { isModuleExports } from "./module-exports.mjs";

const bindingNames = (node: Node): string[] => {
  if (node.type === "Identifier") {
    return [node.name];
  }

  if (node.type === "AssignmentPattern") {
    return bindingNames(node.left);
  }

  if (node.type === "RestElement") {
    return bindingNames(node.argument);
  }

  if (node.type === "ObjectPattern") {
    return node.properties.flatMap((property) =>
      bindingNames(property.type === "Property" ? property.value : property.argument)
    );
  }

  return node.type === "ArrayPattern"
    ? node.elements.flatMap((element) => (element ? bindingNames(element) : []))
    : [];
};

const exportedName = (node: Node): string[] => {
  if (node.type === "Identifier") {
    return [node.name];
  }

  if (node.type === "TSQualifiedName") {
    return exportedName(node.left);
  }

  const literal = z.string().safeParse(node.type === "Literal" ? node.value : undefined);

  return literal.success ? [literal.data] : [];
};

const declarationNames = (node: Node): string[] => {
  if (node.type === "VariableDeclaration") {
    return node.declarations.flatMap(({ id }) => bindingNames(id));
  }

  return "id" in node && node.id ? exportedName(node.id) : [];
};

const publicNames = (node: Node): string[] => {
  if (node.type === "ExportDefaultDeclaration") {
    return ["default"];
  }

  if (node.type === "ExportAllDeclaration") {
    return node.exported ? exportedName(node.exported) : [];
  }

  if (node.type !== "ExportNamedDeclaration") {
    return [];
  }

  return node.declaration
    ? declarationNames(node.declaration)
    : node.specifiers.flatMap(({ exported }) => exportedName(exported));
};

const maxExports: RuleModule = {
  meta: {
    schema: [],
    messages: {
      esm: "Maximum 5 explicit ESM exports per file.",
      commonjs: "Maximum 5 properties in a CommonJS export object.",
    },
  },
  create(context): ReturnType<RuleModule["create"]> {
    const reportObject = (expression: Node) => {
      const node = unwrapExpression(expression);

      if (node?.type === "ObjectExpression" && node.properties.length > 5) {
        for (const property of node.properties) {
          context.report({ node: property, messageId: "commonjs" });
        }
      }
    };

    return {
      Program(node) {
        const seen = new Set<string>();

        for (const statement of node.body) {
          for (const name of publicNames(statement)) {
            if (seen.has(name)) {
              continue;
            }

            seen.add(name);

            if (seen.size > 5) {
              context.report({ node: statement, messageId: "esm" });
            }
          }
        }
      },
      TSExportAssignment(node) {
        reportObject(node.expression);
      },
      AssignmentExpression(node) {
        if (isModuleExports(node.left, context.sourceCode)) {
          reportObject(node.right);
        }
      },
    };
  },
};

export default maxExports;
