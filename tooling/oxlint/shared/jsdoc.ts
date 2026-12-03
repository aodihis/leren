import type { ESTree, SourceCode } from "@oxlint/plugins";

const BLANK_LINE = /\n[^\S\n]*\n/;

/**
 * Returns the JSDoc block directly above a declaration. An exported declaration has its JSDoc above
 * the `export` keyword, so the export statement is looked at instead. A block followed by a blank
 * line documents the file, not the declaration.
 */
export function leadingJsdoc(
  sourceCode: SourceCode,
  node: ESTree.Node,
): ESTree.Comment | undefined {
  const parent = node.parent;

  const target =
    parent?.type === "ExportNamedDeclaration" || parent?.type === "ExportDefaultDeclaration"
      ? parent
      : node;

  const comment = sourceCode.getCommentsBefore(target).at(-1);

  if (comment?.type !== "Block" || !comment.value.startsWith("*")) return undefined;

  return BLANK_LINE.test(sourceCode.text.slice(comment.range[1], target.range[0]))
    ? undefined
    : comment;
}
