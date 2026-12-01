import type { Node as OxcNode, TSModuleBlock, TSModuleDeclaration } from "@oxc-project/types";
import type { Rule, Scope } from "eslint";

// Keep the consumed scope surface structural; these rules need no compiler API.
// Older AST producers may retain nested namespace bodies.
type NamespaceDeclaration = Omit<TSModuleDeclaration, "body"> & {
  body?: NamespaceDeclaration | TSModuleBlock;
};

export type Node = OxcNode | NamespaceDeclaration;

type DefinitionType =
  | Scope.Definition["type"]
  | "TSEnumName"
  | "TSEnumMember"
  | "TSModuleName"
  | "Type";

export type Definition = {
  name: Node;
  isVariableDefinition?: boolean;
  isTypeDefinition?: boolean;
} & (
  | {
      type: "Variable";
      node: Extract<Node, { type: "VariableDeclarator" }>;
      parent: Extract<Node, { type: "VariableDeclaration" }>;
    }
  | {
      type: Exclude<DefinitionType, "Variable">;
      node: Node;
      parent?: Node | null;
    }
);

interface Variable {
  defs: Definition[];
  references: Reference[];
}

export interface Reference {
  identifier: Node;
  resolved?: Variable | null;
  init?: boolean;
  isTypeReference?: boolean;
  isValueReference?: boolean;
  isRead: () => boolean;
  isWrite: () => boolean;
}

export interface SourceCode {
  getScope: (node: Node) => { references: Reference[] };
  getDeclaredVariables: (node: Node) => Variable[];
}

interface Context {
  sourceCode: SourceCode;
  options: readonly unknown[];
  report: (descriptor: {
    node: Node;
    messageId: string;
    data?: Record<string, string | number>;
  }) => void;
}

type Listener = {
  [Type in Node["type"]]?: (
    node: Node & { type: Type } & (Type extends "Program" ? unknown : { parent: Node })
  ) => void;
};

export interface RuleModule {
  meta: Rule.RuleMetaData;
  create: (context: Context) => Listener;
}
