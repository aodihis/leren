import { describe, expect, it } from "vitest";
import { toPlainText } from "./plain-text";

describe("toPlainText", () => {
  it("removes the syntax of headings, emphasis, quotes and rules and keeps their text", () => {
    const body = "## Support hours\n\n> **Saturday:** 09:00 to _12:00_\n\n***\n\nSee you.";

    expect(toPlainText(body)).toBe("Support hours\n\nSaturday: 09:00 to 12:00\n\nSee you.");
  });

  it("writes a link as its text and address, and a link to itself as its text", () => {
    expect(toPlainText("Open [the help desk](https://help.example.com/atlas).")).toBe(
      "Open the help desk (https://help.example.com/atlas).",
    );
    expect(toPlainText("Write to [support@acme.example](mailto:support@acme.example).")).toBe(
      "Write to support@acme.example.",
    );
  });

  it("writes a link with a separate definition as its text and address", () => {
    const body =
      "See [the plan][1] and [plan].\n\n[1]: https://x.example/plan\n[plan]: https://x.example/p";

    expect(toPlainText(body)).toBe(
      "See the plan (https://x.example/plan) and plan (https://x.example/p).",
    );
  });

  it("writes an image as its alt text", () => {
    expect(toPlainText("Our logo: ![Atlas](https://cdn.example.com/a.png)")).toBe(
      "Our logo: Atlas",
    );
  });

  it("writes every bullet with a hyphen and keeps the numbers of a numbered list", () => {
    expect(toPlainText("* Monday\n+ Tuesday")).toBe("- Monday\n\n- Tuesday");
    expect(toPlainText("1. Open the form\n2. Send it")).toBe("1. Open the form\n2. Send it");
  });

  it("keeps the exact content of code", () => {
    expect(toPlainText("Upload `*.csv` or `__init__.py`.")).toBe("Upload *.csv or __init__.py.");
    expect(toPlainText("~~~\n# run this first\n* wildcard\n~~~")).toBe(
      "# run this first\n* wildcard",
    );
  });

  it("keeps plain text that only looks like Markdown", () => {
    const body =
      "Price: 2 * 3 seats = USD 60. Write to first_last@example.com about report__2024__v2.pdf, issue #12 and C#.";

    expect(toPlainText(body)).toBe(body);
  });

  it("keeps the line breaks of a paragraph", () => {
    expect(toPlainText("Hi Sam,\r\nThe deadline is Friday.\r\n\r\nKind regards")).toBe(
      "Hi Sam,\r\nThe deadline is Friday.\n\nKind regards",
    );
  });
});
