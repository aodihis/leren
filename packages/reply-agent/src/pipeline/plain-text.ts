import type { Nodes, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

function bareLink(value: string): string {
  return value
    .trim()
    .replace(/^(https?:\/\/|mailto:)/i, "")
    .replace(/\/$/, "")
    .toLowerCase();
}

function blocks(nodes: readonly RootContent[]): string {
  return nodes
    .flatMap((node) => {
      const text = textOf(node);

      return text ? [text] : [];
    })
    .join("\n\n");
}

/** The text of a node and its children without Markdown syntax. Code keeps its exact content. */
function textOf(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "code":
    case "html":
      return node.value;
    case "break":
      return "\n";
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "link": {
      const text = node.children.map(textOf).join("");

      return bareLink(text) === bareLink(node.url) ? text : `${text} (${node.url})`;
    }

    case "list":
      return node.children
        .map((item, index) => {
          const marker = node.ordered ? `${(node.start ?? 1) + index}.` : "-";

          return `${marker} ${blocks(item.children).replaceAll("\n", "\n  ")}`;
        })
        .join("\n");
    case "root":
    case "blockquote":
      return blocks(node.children);
    default:
      return "children" in node ? node.children.map(textOf).join("") : "";
  }
}

/**
 * Turns the Markdown that a model may write into plain text, because a reply is sent as a plain
 * text email. A CommonMark parser reads the reply, so text that only looks like Markdown and the
 * content of code stay as written. A link keeps its text and address.
 */
export function toPlainText(body: string): string {
  return textOf(fromMarkdown(body)).trim();
}
