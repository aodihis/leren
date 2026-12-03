import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { leadingJsdoc } from "../shared/jsdoc.ts";

const FUNCTION_VALUES = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "ClassExpression",
]);

function holdsFunction(declaration: ESTree.VariableDeclaration): boolean {
  return declaration.declarations.every(
    (declarator) => declarator.init !== null && FUNCTION_VALUES.has(declarator.init.type),
  );
}

const EMPTY_TYPES = new Set(["TSUndefinedKeyword", "TSNullKeyword"]);

/**
 * Whether a property is annotated with a function type literal, alone or in a union with
 * `undefined` or `null`. The check is syntactic, so a named alias of a function type is not seen.
 */
function hasFunctionType(property: ESTree.TSPropertySignature): boolean {
  const type = property.typeAnnotation?.typeAnnotation;

  if (!type) return false;

  const members = type.type === "TSUnionType" ? type.types : [type];

  return (
    members.some((member) => member.type === "TSFunctionType") &&
    members.every((member) => member.type === "TSFunctionType" || EMPTY_TYPES.has(member.type))
  );
}

export const noVariableCommentsRule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow JSDoc on variables and type properties; document the function, class or type that uses them.",
    },
    messages: {
      variable:
        "Do not document a variable. Give it a clear name, or state the invariant in the JSDoc of the function that uses it.",
      property:
        "Do not document a property. Give it a clear name, or describe it in the JSDoc of the type or the function that uses it.",
    },
  },
  createOnce(context) {
    return {
      VariableDeclaration(node) {
        const comment = holdsFunction(node) ? undefined : leadingJsdoc(context.sourceCode, node);

        if (comment) context.report({ node: comment, messageId: "variable" });
      },
      TSPropertySignature(node) {
        const comment = hasFunctionType(node) ? undefined : leadingJsdoc(context.sourceCode, node);

        if (comment) context.report({ node: comment, messageId: "property" });
      },
    };
  },
});
