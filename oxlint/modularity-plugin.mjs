import { isForwarded, isGlobalReference } from "./modularity-bindings.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";

/** @typedef {import("eslint").Rule.RuleModule} RuleModule */
/** @typedef {import("eslint").Rule.RuleContext["sourceCode"]} SourceCode */
/** @typedef {import("eslint").Rule.Node} Node */

const message = "Import directly from the module that owns the export.";

/** @param {Node} node - Assignment target. @param {SourceCode} source - Current lint source. */
const isModuleExports = (node, source) => {
  const target = unwrapExpression(node);

  if (target?.type !== "MemberExpression") {
    return false;
  }

  const property = unwrapExpression(target.property);

  if (!property) {
    return false;
  }

  const matches = target.computed
    ? property.type === "Literal" && property.value === "exports"
    : property.type === "Identifier" && property.name === "exports";

  return isGlobalReference(unwrapExpression(target.object), "module", source) && matches;
};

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

export default { meta: { name: "modularity" }, rules: { "no-reexports": noReexports } };
