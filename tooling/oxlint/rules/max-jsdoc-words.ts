import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { leadingJsdoc } from "../shared/jsdoc.ts";

const DEFAULT_MAX = 50;
const DEFAULT_MAX_TYPE = 15;
const BLOCK_TAG = /^@\w/;
const WORD = /[\p{L}\p{N}]/u;

/**
 * Counts the words of a JSDoc description. The description ends at the first block tag, so the text
 * of tags such as `@param` and `@returns` is not counted. A word is any run of non-space characters
 * that holds a letter or a digit.
 */
function countDescriptionWords(value: string): number {
  const description: string[] = [];

  for (const line of value.split("\n")) {
    const text = line.replace(/^\s*\*?\s?/, "").trim();

    if (BLOCK_TAG.test(text)) break;
    description.push(text);
  }

  return description
    .join(" ")
    .split(/\s+/)
    .filter((word) => WORD.test(word)).length;
}

export const maxJsdocWordsRule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Limit the length of a JSDoc description so that it stays concise.",
    },
    schema: [
      {
        type: "object",
        properties: {
          max: { type: "integer", minimum: 1 },
          maxType: { type: "integer", minimum: 1 },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      tooLong:
        "This JSDoc description has {{count}} words; the limit is {{max}}. Keep the invariants and drop implementation details, history and scenarios.",
    },
  },
  createOnce(context) {
    let typeComments = new Set<number>();

    function collectType(node: ESTree.Node) {
      const comment = leadingJsdoc(context.sourceCode, node);

      if (comment) typeComments.add(comment.range[0]);
    }

    return {
      Program() {
        typeComments = new Set();
      },
      TSTypeAliasDeclaration: collectType,
      TSInterfaceDeclaration: collectType,
      "Program:exit"() {
        const options = (context.options[0] ?? {}) as { max?: number; maxType?: number };
        const max = options.max ?? DEFAULT_MAX;
        const maxType = options.maxType ?? DEFAULT_MAX_TYPE;

        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type !== "Block" || !comment.value.startsWith("*")) continue;

          const limit = typeComments.has(comment.range[0]) ? maxType : max;
          const count = countDescriptionWords(comment.value.slice(1));

          if (count > limit) {
            context.report({
              node: comment,
              messageId: "tooLong",
              data: { count: String(count), max: String(limit) },
            });
          }
        }
      },
    };
  },
});
