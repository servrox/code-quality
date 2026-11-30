import { isForwarded } from "./modularity-bindings.mjs";

/** @typedef {import("eslint").Rule.RuleModule} RuleModule */
/** @typedef {import("eslint").Rule.Node} Node */

const message = "Import directly from the module that owns the export.";

/** @param {Node} node - Assignment target. */
const isModuleExports = (node) => {
  if (node.type !== "MemberExpression" || node.object.type !== "Identifier") {
    return false;
  }

  const { property } = node;

  const matches = node.computed
    ? property.type === "Literal" && property.value === "exports"
    : property.type === "Identifier" && property.name === "exports";

  return node.object.name === "module" && matches;
};

/** @type {RuleModule} */
const noReexports = {
  meta: { schema: [], messages: { directImport: message } },
  create(context) {
    /** @param {Node} node - Export syntax to diagnose. */
    const report = (node) => {
      context.report({ node, messageId: "directImport" });
    };

    /** @param {Node | null | undefined} node - A local export operand. */
    const reportForwarded = (node) => {
      if (node && isForwarded(node, context.sourceCode)) {
        report(node);
      }
    };

    return {
      ExportAllDeclaration: report,
      ExportNamedDeclaration(node) {
        if (node.source) {
          report(node);

          return;
        }

        for (const specifier of node.specifiers) {
          reportForwarded(specifier.local);
        }

        if (node.declaration?.type === "VariableDeclaration") {
          for (const declaration of node.declaration.declarations) {
            reportForwarded(declaration.init);
          }
        }
      },
      ExportDefaultDeclaration(node) {
        reportForwarded(node.declaration);
      },
      /** @param {Node} node - External TypeScript import equals declaration. */
      'TSImportEqualsDeclaration[moduleReference.type="TSExternalModuleReference"]'(node) {
        if (node.parent?.type === "ExportNamedDeclaration") {
          report(node);
        }
      },
      AssignmentExpression(node) {
        if (!isModuleExports(node.left) || node.right.type !== "ObjectExpression") {
          return;
        }

        for (const property of node.right.properties) {
          if (property.type === "Property") {
            reportForwarded(property.value);
          }
        }
      },
    };
  },
};

export default { meta: { name: "modularity" }, rules: { "no-reexports": noReexports } };
