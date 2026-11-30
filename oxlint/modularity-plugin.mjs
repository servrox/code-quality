/** @typedef {import("eslint").Rule.RuleModule} RuleModule */

const message = "Import directly from the module that owns the export.";

/** @type {RuleModule} */
const noReexports = {
  meta: { schema: [], messages: { directImport: message } },
  create(context) {
    const imported = new Set();

    /** @param {import("eslint").Rule.Node} node - Export syntax to diagnose. */
    const report = (node) => {
      context.report({ node, messageId: "directImport" });
    };

    /** @param {import("eslint").Rule.Node | null | undefined} node - A local export operand. */
    const reportImported = (node) => {
      if (node?.type === "Identifier" && imported.has(node.name)) {
        report(node);
      }
    };

    return {
      Program(node) {
        for (const statement of node.body) {
          if (statement.type === "ImportDeclaration") {
            for (const specifier of statement.specifiers) {
              imported.add(specifier.local.name);
            }
          }
        }
      },
      ExportAllDeclaration: report,
      ExportNamedDeclaration(node) {
        if (node.source) {
          report(node);

          return;
        }

        for (const specifier of node.specifiers) {
          reportImported(specifier.local);
        }

        if (node.declaration?.type === "VariableDeclaration") {
          for (const declaration of node.declaration.declarations) {
            reportImported(declaration.init);
          }
        }
      },
      ExportDefaultDeclaration(node) {
        reportImported(node.declaration);
      },
    };
  },
};

export default { meta: { name: "modularity" }, rules: { "no-reexports": noReexports } };
