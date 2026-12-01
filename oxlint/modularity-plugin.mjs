import booleanSelector from "./boolean-selector.mjs";
import { isForwarded } from "./modularity-bindings.mjs";
import { isModuleExports } from "./module-exports.mjs";
import passThroughExports from "./pass-through-exports.mjs";
import publicMethods from "./public-methods.mjs";

/** @typedef {import("eslint").Rule.RuleModule} RuleModule */
/** @typedef {import("eslint").Rule.Node} Node */

const message = "Import directly from the module that owns the export.";

/** @param {Node} node - Candidate CommonJS export object. @param {(node: Node) => void} reportForwarded - Diagnose each forwarded value. */
const reportObject = (node, reportForwarded) => {
  if (node.type === "ObjectExpression") {
    for (const property of node.properties) {
      if (property.type === "Property") {
        reportForwarded(property.value);
      }
    }
  }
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
      /** @param {Node & { moduleReference: Node }} node - TypeScript import equals declaration. */
      TSImportEqualsDeclaration(node) {
        if (node.parent?.type === "ExportNamedDeclaration") {
          reportForwarded(node.moduleReference);
        }
      },
      /** @param {Node & { expression: Node }} node - TypeScript CommonJS export. */
      TSExportAssignment(node) {
        reportObject(node.expression, reportForwarded);
      },
      AssignmentExpression(node) {
        if (isModuleExports(node.left, context.sourceCode)) {
          reportObject(node.right, reportForwarded);
        }
      },
    };
  },
};

export default {
  meta: { name: "modularity" },
  rules: {
    "no-reexports": noReexports,
    "no-pass-through-exports": passThroughExports,
    "no-boolean-selector": booleanSelector,
    "max-public-methods": publicMethods,
  },
};
