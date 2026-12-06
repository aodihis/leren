import type { Nodes, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

type Urls = ReadonlyMap<string, string>;

function bareLink(value: string): string {
  return value
    .trim()
    .replace(/^(https?:\/\/|mailto:)/i, "")
    .replace(/\/$/, "")
    .toLowerCase();
}

function writeLink(text: string, url: string): string {
  return bareLink(text) === bareLink(url) ? text : `${text} (${url})`;
}

/** Collects the address of every link definition, such as `[1]: https://example.com`, by identifier. */
function collectUrls(node: Nodes, urls: Map<string, string>): Map<string, string> {
  if (node.type === "definition") {
    urls.set(node.identifier, node.url);
  }

  if ("children" in node) {
    for (const child of node.children) {
      collectUrls(child, urls);
    }
  }

  return urls;
}

function blocks(nodes: readonly RootContent[], urls: Urls): string {
  return nodes
    .flatMap((node) => {
      const text = textOf(node, urls);

      return text ? [text] : [];
    })
    .join("\n\n");
}

/** The text of a node and its children without Markdown syntax. Code keeps its exact content. */
function textOf(node: Nodes, urls: Urls): string {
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
    case "link":
      return writeLink(node.children.map((child) => textOf(child, urls)).join(""), node.url);
    case "linkReference": {
      const text = node.children.map((child) => textOf(child, urls)).join("");
      const url = urls.get(node.identifier);

      return url === undefined ? text : writeLink(text, url);
    }

    case "list":
      return node.children
        .map((item, index) => {
          const marker = node.ordered ? `${(node.start ?? 1) + index}.` : "-";

          return `${marker} ${blocks(item.children, urls).replaceAll("\n", "\n  ")}`;
        })
        .join("\n");
    case "root":
    case "blockquote":
      return blocks(node.children, urls);
    default:
      return "children" in node ? node.children.map((child) => textOf(child, urls)).join("") : "";
  }
}

/**
 * Turns the Markdown that a model may write into plain text, because a reply is sent as a plain
 * text email. A CommonMark parser reads the reply, so text that only looks like Markdown and the
 * content of code stay as written. A link keeps its text and address.
 */
export function toPlainText(body: string): string {
  const tree = fromMarkdown(body);

  return textOf(tree, collectUrls(tree, new Map())).trim();
}
