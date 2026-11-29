/**
 * The rules of an email template that the browser and the server share (decision 0072). This
 * module has no dependencies, so the platform can import it through `@leren/inbox/email-template-rules`.
 */

/** The placeholder that marks where the reply goes in the body of an email template. */
export const REPLY_PLACEHOLDER = "{reply}";

/** The scheme of an address that a link may use: `http`, `https` or `mailto`. */
export const LINK_SCHEME = /^(https?:\/\/|mailto:)/i;

/** Counts the reply placeholders in the body of an email template. */
export function countReplyPlaceholders(body: string): number {
  return body.split(REPLY_PLACEHOLDER).length - 1;
}

/** Whether a link may point to `href`: only an absolute `http`, `https` or `mailto` address. */
export function isAbsoluteLink(href: string): boolean {
  return LINK_SCHEME.test(href);
}

/** Whether an image may load from `src`: only an absolute `https` address is allowed. */
export function isExternalImageSrc(src: string): boolean {
  return /^https:\/\/[^/\s]+/i.test(src);
}
