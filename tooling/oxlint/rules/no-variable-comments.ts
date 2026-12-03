import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { leadingJsdoc } from "../shared/jsdoc.ts";

const FUNCTION_VALUES = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "ClassExpression",
]);

function holdsFunction(declaration: ESTree.VariableDeclaration): boolean {
  return declaration.declarations.some(
    (declarator) => declarator.init !== null && FUNCTION_VALUES.has(declarator.init.type),
  );
}

function hasFunctionType(property: ESTree.TSPropertySignature): boolean {
  return property.typeAnnotation?.typeAnnotation.type === "TSFunctionType";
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
