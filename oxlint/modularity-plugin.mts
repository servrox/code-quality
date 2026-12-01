import type { Node, RuleModule } from "./ast.mjs";
import booleanSelector from "./boolean-selector.mjs";
import commonJsExports from "./commonjs-exports.mjs";
import maxExports from "./max-exports.mjs";
import maxTopLevelFunctions from "./max-top-level-functions.mjs";
import { isForwarded } from "./modularity-bindings.mjs";
import { isModuleExports } from "./module-exports.mjs";
import passThroughExports from "./pass-through-exports.mjs";
import publicMethods from "./public-methods.mjs";

const message = "Import directly from the module that owns the export.";

const reportObject = (node: Node, reportForwarded: (node: Node) => void) => {
  if (node.type === "ObjectExpression") {
    for (const property of node.properties) {
      if (property.type === "Property") {
        reportForwarded(property.value);
      }
    }
  }
};

const noReexports: RuleModule = {
  meta: { schema: [], messages: { directImport: message } },
  create(context): ReturnType<RuleModule["create"]> {
    const report = (node: Node) => {
      context.report({ node, messageId: "directImport" });
    };

    const reportForwarded = (node: Node | null | undefined) => {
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

      TSImportEqualsDeclaration(node) {
        if (node.parent?.type === "ExportNamedDeclaration") {
          reportForwarded(node.moduleReference);
        }
      },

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
    "max-exports": maxExports,
    "no-uncountable-exports": commonJsExports,
    "max-top-level-functions": maxTopLevelFunctions,
    "max-public-methods": publicMethods,
  },
};
