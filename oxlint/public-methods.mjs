import { z } from "zod";

import { unwrapExpression } from "./modularity-expressions.mjs";
import { isFunction, resolveLocalValue, visitModuleExports } from "./module-exports.mjs";

/** @typedef {import("eslint").Rule.Node} Node */
/** @typedef {import("eslint").Rule.RuleContext} Context */
/** @typedef {Node & { key?: Node, value?: Node | null, accessibility?: string | null, static?: boolean, computed?: boolean, kind?: string, declare?: boolean }} Member */

const memberTypes = new Set([
  "Property",
  "MethodDefinition",
  "PropertyDefinition",
  "AccessorProperty",
]);

const optionsSchema = z.object({ max: z.number().int().positive().default(5) });

/** @param {Node} node - Resolved exported value. @returns {Member[]} - Direct members with their source order preserved. */
const membersOf = (node) => {
  if (node.type === "ObjectExpression") {
    return node.properties;
  }

  if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
    return "declare" in node && node.declare === true ? [] : node.body.body;
  }

  return [];
};

/** @param {Member} member - Direct class or object member. */
const isPublic = (member) =>
  memberTypes.has(member.type) &&
  member.key?.type !== "PrivateIdentifier" &&
  !["private", "protected"].includes(member.accessibility) &&
  member.kind !== "constructor" &&
  member.declare !== true;

/** Count inline implementations and resolved local callable aliases.
 * @param {Member} member - Public member whose runtime value is inspected.
 * @param {Context["sourceCode"]} source - Current lint source for local binding resolution.
 */
const isCallable = (member, source) => {
  if (member.type === "AccessorProperty") {
    return true;
  }

  const value = resolveLocalValue(member.value, source);

  return value !== null && value !== undefined && isFunction(value);
};

/** @param {Member} member - Public callable member. @returns {string | null} - Statically known key; dynamic keys are not inferred. */
const publicKey = (member) => {
  const key = unwrapExpression(member.key);

  if (!key) {
    return null;
  }

  if (key.type === "Identifier" && member.computed !== true) {
    return key.name;
  }

  if (key.type === "Literal" && !("regex" in key)) {
    return String(key.value);
  }

  if (key.type === "TemplateLiteral" && key.expressions.length === 0) {
    return key.quasis[0].value.cooked;
  }

  return null;
};

/** @param {Node} node - Exported class or object. @param {Context} context - Lint context. @param {number} max - Maximum public callable keys per container. */
const reportExcess = (node, context, max) => {
  const seen = new Set();

  const members = membersOf(node).filter(isPublic);

  for (const member of members.filter((candidate) => isCallable(candidate, context.sourceCode))) {
    const key = publicKey(member);
    const identity = `${member.static === true ? "static" : "instance"}:${key}`;

    if (key === null || seen.has(identity)) {
      continue;
    }

    seen.add(identity);

    if (seen.size > max) {
      context.report({ node: member.key ?? member, messageId: "excessMethod", data: { max } });
    }
  }
};

/** @type {import("eslint").Rule.RuleModule} */
const maxPublicMethods = {
  meta: {
    type: "suggestion",
    docs: { description: "Limit public callable keys on exported classes and object literals." },
    schema: [
      {
        type: "object",
        properties: { max: { type: "integer", minimum: 1 } },
        additionalProperties: false,
      },
    ],
    messages: {
      excessMethod:
        "Maximum {{max}} public methods per exported class or object. Hide implementation details behind a smaller interface; separate independent responsibilities.",
    },
  },
  create(context) {
    const { max } = optionsSchema.parse(context.options[0] ?? {});

    return visitModuleExports(context, (node) => {
      reportExcess(node, context, max);
    });
  },
};

export default maxPublicMethods;
