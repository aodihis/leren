import { describe, expect, it } from "vitest";

import { renderEmailTemplate, sanitizeEmailTemplate } from "./email-template";

describe("sanitizeEmailTemplate", () => {
  it("keeps the allowed formatting and the placeholder", () => {
    const body =
      '<p>Hi,</p><p>{reply}</p><hr /><p><strong>Erin</strong> <a href="https://x.test">site</a></p>';

    expect(sanitizeEmailTemplate(body)).toBe(body);
  });

  it("keeps the alignment of paragraphs and the size of images, and no other style", () => {
    const body =
      '<p style="text-align: center; color: red">{reply}</p><p><img src="https://x.test/a.png" width="120" height="40" /></p>';

    expect(sanitizeEmailTemplate(body)).toBe(
      '<p style="text-align:center">{reply}</p><p><img src="https://x.test/a.png" width="120" height="40" /></p>',
    );
  });

  it("keeps an image from an external https address", () => {
    const body = '<p>{reply}</p><p><img src="https://cdn.example.com/logo.png" alt="Logo"></p>';

    expect(sanitizeEmailTemplate(body)).toBe(
      '<p>{reply}</p><p><img src="https://cdn.example.com/logo.png" alt="Logo" /></p>',
    );
  });

  it.each([
    ["an embedded image", "data:image/png;base64,iVBORw0KGgo="],
    ["an attachment", "cid:logo"],
    ["a plain http address", "http://cdn.example.com/logo.png"],
    ["a relative address", "/logo.png"],
    ["a protocol-relative address", "//cdn.example.com/logo.png"],
  ])("removes an image from %s", (_label, src) => {
    expect(sanitizeEmailTemplate(`<p>{reply}<img src="${src}"></p>`)).toBe("<p>{reply}</p>");
  });

  it("keeps the placeholder out of attributes and drops links that are not absolute", () => {
    const body =
      '<p>{reply}</p><p><img src="https://x.test/a.png" alt="{reply}"><a href="example.com">a</a></p>';

    expect(sanitizeEmailTemplate(body)).toBe(
      '<p>{reply}</p><p><img src="https://x.test/a.png" alt="" /><a>a</a></p>',
    );
  });

  it("removes scripts, event handlers, styles and unsafe links", () => {
    const body =
      '<p onclick="x()" style="color:red">Hi</p><script>alert(1)</script><img src="x"><a href="javascript:alert(1)">a</a>';

    expect(sanitizeEmailTemplate(body)).toBe("<p>Hi</p><a>a</a>");
  });
});

describe("renderEmailTemplate", () => {
  const body = "<p>Hi,</p><p>{reply}</p><p>Regards,<br>Erin</p>";

  it("replaces a placeholder paragraph with the paragraphs of the reply", () => {
    const rendered = renderEmailTemplate(body, "First line\nsecond line\n\nNext paragraph");

    expect(rendered.html).toBe(
      "<p>Hi,</p><p>First line<br>second line</p><p>Next paragraph</p><p>Regards,<br>Erin</p>",
    );
    expect(rendered.text).toBe(
      "Hi,\n\nFirst line\nsecond line\n\nNext paragraph\n\nRegards,\nErin",
    );
  });

  it("finds the placeholder in a heading and leaves images out of the plain text", () => {
    const rendered = renderEmailTemplate(
      '<h2>Hi {reply}</h2><p><img src="https://x.test/logo.png" alt="Logo"></p>',
      "Thanks",
    );

    expect(rendered.text).toBe("Hi Thanks");
  });

  it("writes a link address in the plain text only when the link text is not the address", () => {
    const rendered = renderEmailTemplate(
      '<p>{reply}</p><p><a href="https://acme.example.com/">acme.example.com</a> · <a href="https://acme.example.com/help">Help</a></p>',
      "Thanks",
    );

    expect(rendered.text).toBe("Thanks\n\nacme.example.com · Help [https://acme.example.com/help]");
  });

  it("escapes markup in the reply", () => {
    expect(renderEmailTemplate(body, "<b>1 < 2</b>").html).toContain(
      "<p>&lt;b&gt;1 &lt; 2&lt;/b&gt;</p>",
    );
  });

  it("keeps replacement patterns in the reply literal", () => {
    const rendered = renderEmailTemplate(body, "Costs $& and $1");

    expect(rendered.html).toContain("<p>Costs $&amp; and $1</p>");
    expect(rendered.text).toContain("Costs $& and $1");
  });

  it("puts the reply inline when the placeholder shares a paragraph", () => {
    const rendered = renderEmailTemplate("<p>Hi, {reply} Bye</p>", "One\n\nTwo");

    expect(rendered.html).toBe("<p>Hi, One<br><br>Two Bye</p>");
    expect(rendered.text).toBe("Hi, One\n\nTwo Bye");
  });
});
