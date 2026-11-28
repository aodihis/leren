import { describe, expect, it } from "vitest";
import { isTimezone } from "./timezone";

describe("isTimezone", () => {
  it("accepts an IANA zone name and UTC", () => {
    expect(isTimezone("Asia/Jakarta")).toBe(true);
    expect(isTimezone("UTC")).toBe(true);
  });

  it("rejects a name that is not a zone", () => {
    expect(isTimezone("Not/AZone")).toBe(false);
    expect(isTimezone("")).toBe(false);
  });
});
