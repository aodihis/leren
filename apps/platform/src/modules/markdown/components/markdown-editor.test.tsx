import { MarkdownEditor } from "@leren/ui";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

describe("MarkdownEditor", () => {
  it("shows bold text and a list from the markdown it is given", async () => {
    render(<MarkdownEditor defaultValue={"Hi **there**\n\n- one\n- two"} onChange={vi.fn()} />);

    await waitFor(() => expect(screen.getByText("there").tagName).toBe("STRONG"));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("reports a change as markdown when a toolbar button is used", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(<MarkdownEditor defaultValue="First step" onChange={onChange} />);
    await user.click(await screen.findByRole("textbox"));
    await user.click(screen.getByRole("button", { name: "Numbered list" }));

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("1. First step"));
  });

  it("keeps the text of Markdown that the toolbar cannot write", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(
      <MarkdownEditor
        defaultValue={"## Prices\n\nUse `ABC123` at [our site](https://example.com/plans)."}
        onChange={onChange}
      />,
    );

    expect((await screen.findByRole("heading", { name: "Prices" })).tagName).toBe("H2");
    expect(screen.getByText("ABC123").tagName).toBe("CODE");
    expect(screen.getByRole("link", { name: "our site" }).getAttribute("href")).toBe(
      "https://example.com/plans",
    );

    await user.click(screen.getByRole("textbox"));
    await user.keyboard("x");

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.lastCall?.[0]).toContain("## xPrices");
    expect(onChange.mock.lastCall?.[0]).toContain("`ABC123`");
    expect(onChange.mock.lastCall?.[0]).toContain("[our site](https://example.com/plans)");
  });

  it("offers only bold and the two list types", async () => {
    render(<MarkdownEditor defaultValue="" onChange={vi.fn()} />);

    const toolbar = await screen.findByRole("toolbar");

    expect(toolbar.querySelectorAll("button")).toHaveLength(3);
  });
});
