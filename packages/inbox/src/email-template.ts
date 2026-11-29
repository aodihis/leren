import { compile } from "html-to-text";
import sanitizeHtml from "sanitize-html";

import {
  LINK_SCHEME,
  REPLY_PLACEHOLDER,
  isAbsoluteLink,
  isExternalImageSrc,
} from "./email-template-rules";

/**
 * Removes the placeholder from every attribute, so it can only appear in text, and drops a link
 * address that is not absolute, which a mail client would resolve against nothing.
 */
function cleanAttributes(tagName: string, attribs: sanitizeHtml.Attributes) {
  const cleaned = Object.fromEntries(
    Object.entries(attribs).map(([name, value]) => [name, value.replaceAll(REPLY_PLACEHOLDER, "")]),
  );

  if (tagName === "a" && !isAbsoluteLink(cleaned.href ?? "")) {
    delete cleaned.href;
  }

  return { tagName, attribs: cleaned };
}

/**
 * What an email template may contain (decision 0072). The only style kept is text alignment. Links
 * must be absolute `http`, `https` or `mailto` addresses, images must load from absolute `https`
 * addresses, and the placeholder may not sit in an attribute.
 */
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "h1",
    "h2",
    "h3",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "ul",
    "ol",
    "li",
    "blockquote",
    "hr",
    "a",
    "img",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt", "width", "height"],
    p: ["style"],
    h1: ["style"],
    h2: ["style"],
    h3: ["style"],
  },
  allowedStyles: { "*": { "text-align": [/^(left|center|right|justify)$/] } },
  allowProtocolRelative: false,
  transformTags: { a: cleanAttributes, img: cleanAttributes },
  exclusiveFilter: (frame) => frame.tag === "img" && !isExternalImageSrc(frame.attribs.src ?? ""),
};

/**
 * Writes the plain text version. Headings keep their case, so the placeholder in a heading is still
 * found, and images are left out instead of being written as their address.
 */
const toText = compile({
  wordwrap: false,
  selectors: [
    ...["h1", "h2", "h3"].map((selector) => ({ selector, options: { uppercase: false } })),
    { selector: "img", format: "skip" },
  ],
});

/** Reduces a link address or link text to what a reader compares: no scheme, case or end slash. */
function bareAddress(value: string): string {
  return value.trim().replace(LINK_SCHEME, "").replace(/\/$/, "").toLowerCase();
}

/**
 * Replaces each link whose text already is its address, such as `acme.example.com` for
 * `https://acme.example.com`, with its text, so the plain text version does not repeat the address
 * in brackets. Other links keep their address.
 */
function unwrapSelfLinks(html: string): string {
  return html.replaceAll(/<a\s[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/gi, (link, href, text) =>
    bareAddress(href) === bareAddress(text) ? text : link,
  );
}

/** A reply in the two forms of a `multipart/alternative` email. */
type RenderedReply = { text: string; html: string };

/** Removes from the body of an email template everything that the allowlist does not allow. */
export function sanitizeEmailTemplate(body: string): string {
  return sanitizeHtml(body, SANITIZE_OPTIONS);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Turns a plain text reply into HTML. The text is escaped, so the reply never adds markup. As a
 * block, each paragraph becomes a `<p>` element. Inline, inside a paragraph of the email template,
 * paragraphs are separated by two `<br>` elements, because a `<p>` cannot be nested.
 */
function replyToHtml(reply: string, block: boolean): string {
  const paragraphs = reply
    .replaceAll("\r\n", "\n")
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => escapeHtml(paragraph).replaceAll("\n", "<br>"));

  return block
    ? paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join("")
    : paragraphs.join("<br><br>");
}

/**
 * Puts a plain text reply where the placeholder is, which the body must contain exactly once. The
 * body is split on the placeholder instead of replaced, so `$` patterns in the reply stay literal.
 * A placeholder alone in a paragraph is replaced together with that paragraph.
 */
export function renderEmailTemplate(body: string, reply: string): RenderedReply {
  const blockPlaceholder = `<p>${REPLY_PLACEHOLDER}</p>`;
  const block = body.includes(blockPlaceholder);
  const [before = "", after = ""] = body.split(block ? blockPlaceholder : REPLY_PLACEHOLDER);

  const [textBefore = "", textAfter = ""] = toText(unwrapSelfLinks(body)).split(REPLY_PLACEHOLDER);

  return {
    html: `${before}${replyToHtml(reply, block)}${after}`,
    text: `${textBefore}${reply.trim()}${textAfter}`.trim(),
  };
}
