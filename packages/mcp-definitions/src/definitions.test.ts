import { describe, expect, it } from "vitest";
import { z } from "zod";

import { PLAYBOOK_FIELD_GUIDE, TOOLS } from "./definitions";

describe("tool definitions", () => {
  it("describes every tool and every argument of every tool", () => {
    const problems = Object.values(TOOLS).flatMap((tool) => {
      const { properties = {} } = z.toJSONSchema(tool.inputSchema, { io: "input" }) as {
        properties?: Record<string, { description?: string }>;
      };

      const undescribed = Object.entries(properties)
        .filter(([, property]) => !property.description)
        .map(([argument]) => `${tool.name}.${argument}`);

      const description: string = tool.description;

      return description === "" ? [...undescribed, tool.name] : undescribed;
    });

    expect(problems).toEqual([]);
  });

  it("gives every tool a distinct name", () => {
    const names = Object.values(TOOLS).map((tool) => tool.name);

    expect(new Set(names).size).toBe(names.length);
  });

  it("describes every field in the playbook field guide", () => {
    const fields = [...PLAYBOOK_FIELD_GUIDE.playbook, ...PLAYBOOK_FIELD_GUIDE.emailConditions];

    expect(fields.filter((field) => field.description === "")).toEqual([]);
  });
});
