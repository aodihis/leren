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

  it("offers only bold and the two list types", async () => {
    render(<MarkdownEditor defaultValue="" onChange={vi.fn()} />);

    const toolbar = await screen.findByRole("toolbar");

    expect(toolbar.querySelectorAll("button")).toHaveLength(3);
  });
});
