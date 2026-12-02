import { describe, expect, it } from "vitest";

import { fixtureId } from "./fixture-id";

describe("fixtureId", () => {
  it("returns a version 4 UUID", () => {
    expect(fixtureId("pb-hours")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("returns the same UUID for the same label and another one for another label", () => {
    expect(fixtureId("pb-hours")).toBe(fixtureId("pb-hours"));
    expect(fixtureId("pb-hours")).not.toBe(fixtureId("pb-refund"));
  });
});
