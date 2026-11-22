import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

const globalObjects = new Set(["globalThis", "self", "window", "global"]);
const nodeModules = new Set(["buffer", "node:buffer", "crypto", "node:crypto"]);

function propertyName(node: ESTree.MemberExpression): string | undefined {
  const property = node.property;
  if (!node.computed) return property.type === "Identifier" ? property.name : undefined;
  return property.type === "Literal" && typeof property.value === "string" ? property.value : undefined;
}

function memberOf(node: ESTree.Node): ESTree.MemberExpression | undefined {
  const parent = node.parent;
  return parent?.type === "MemberExpression" && parent.object === node ? parent : undefined;
}

/** Ban Node's Buffer and Web Crypto's subtle digest, which React Native's Hermes engine does not provide. */
export const noBufferOrCryptoSubtleRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Disallow Buffer and crypto.subtle in code that must run on Hermes.",
    },
    messages: {
      buffer: "Hermes has no `Buffer`. Use `Uint8Array`, `TextEncoder`, or the base64 helpers in packages/contracts/src/bytes.ts.",
      subtle: "Hermes has no `crypto.subtle`. Use `sha256` from @yargote/artifacts-contracts/serialization.",
      module: "Hermes has no Node `{{source}}` module. Use `Uint8Array`, `TextEncoder`, or @noble/hashes.",
    },
  },
  createOnce(context) {
    function check(node: ESTree.Node, name: string) {
      if (name === "Buffer") context.report({ node, messageId: "buffer" });
      const member = memberOf(node);
      if (name === "crypto" && member && propertyName(member) === "subtle") context.report({ node: member, messageId: "subtle" });
    }
    return {
      "Program:exit"() {
        const globalScope = context.sourceCode.scopeManager.globalScope;
        if (!globalScope) return;
        // Unresolved references and builtin globals without a declaration are the globals; a local binding named Buffer or crypto is allowed.
        const builtins = globalScope.variables.filter((variable) => variable.defs.length === 0).flatMap((variable) => variable.references);
        for (const reference of [...globalScope.through, ...builtins]) {
          const identifier = reference.identifier;
          if (!globalObjects.has(identifier.name)) {
            check(identifier, identifier.name);
            continue;
          }
          const member = memberOf(identifier);
          const name = member && propertyName(member);
          if (member && name) check(member, name);
        }
      },
      ImportDeclaration(node) {
        if (nodeModules.has(node.source.value)) context.report({ node, messageId: "module", data: { source: node.source.value } });
      },
    };
  },
});
