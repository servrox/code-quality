import { z } from "zod";

import type { Node, RuleModule } from "./ast.mjs";
import { unwrapExpression } from "./modularity-expressions.mjs";
import { isFunction, resolveLocalValue, visitModuleExports } from "./module-exports.mjs";

type Context = Parameters<RuleModule["create"]>[0];

type Member = Extract<
  Node,
  {
    type:
      | "Property"
      | "MethodDefinition"
      | "TSAbstractMethodDefinition"
      | "PropertyDefinition"
      | "TSAbstractPropertyDefinition"
      | "AccessorProperty"
      | "TSAbstractAccessorProperty";
  }
> & {
  type: "Property" | "MethodDefinition" | "PropertyDefinition" | "AccessorProperty";
  accessibility?: string | null;
  kind?: string;
  declare?: boolean;
  static?: boolean;
};

const memberTypes: ReadonlySet<string> = new Set<Member["type"]>([
  "Property",
  "MethodDefinition",
  "PropertyDefinition",
  "AccessorProperty",
]);

const optionsSchema = z.object({ max: z.number().int().positive().default(5) });

const isMember = (node: Node): node is Member => memberTypes.has(node.type);

const membersOf = (node: Node): Node[] => {
  if (node.type === "ObjectExpression") {
    return node.properties;
  }

  if (node.type === "ClassDeclaration" || node.type === "ClassExpression") {
    return node.declare === true ? [] : node.body.body;
  }

  return [];
};

const isPublic = (member: Member) =>
  member.key.type !== "PrivateIdentifier" &&
  !["private", "protected"].includes(member.accessibility ?? "public") &&
  member.kind !== "constructor" &&
  member.declare !== true;

const isCallable = (member: Member, source: Context["sourceCode"]) => {
  if (member.type === "AccessorProperty") {
    return true;
  }

  const value = resolveLocalValue(member.value, source);

  return value !== null && value !== undefined && isFunction(value);
};

const publicKey = (member: Member): string | null | undefined => {
  const key = unwrapExpression(member.key);

  if (!key) {
    return null;
  }

  if (key.type === "Identifier" && !member.computed) {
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

const reportExcess = (node: Node, context: Context, max: number) => {
  const seen = new Set();

  const members = membersOf(node).filter(isMember).filter(isPublic);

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

const maxPublicMethods: RuleModule = {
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
  create(context): ReturnType<RuleModule["create"]> {
    const { max } = optionsSchema.parse(context.options[0] ?? {});

    return visitModuleExports(context, (node) => {
      reportExcess(node, context, max);
    });
  },
};

export default maxPublicMethods;
