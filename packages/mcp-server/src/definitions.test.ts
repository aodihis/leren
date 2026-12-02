import { describe, expect, it } from "vitest";

import { PLAYBOOK_FIELD_GUIDE, TOOL_DESCRIPTIONS } from "@leren/mcp-definitions";
import { READ_TOOLS, WRITE_TOOLS } from "./tools";

describe("tool definitions", () => {
  it("describes every tool that has a name constant", () => {
    const named = [...Object.values(READ_TOOLS), ...Object.values(WRITE_TOOLS)];

    expect(named.filter((name) => !(name in TOOL_DESCRIPTIONS))).toEqual([]);
  });

  it("describes every field in the playbook field guide", () => {
    const fields = [...PLAYBOOK_FIELD_GUIDE.playbook, ...PLAYBOOK_FIELD_GUIDE.emailConditions];

    expect(fields.filter((field) => field.description === "")).toEqual([]);
  });
});
