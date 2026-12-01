import { describe, expect, it } from "vitest";
import { createUlid, isValidUlid } from "../src/index.js";

describe("ULID generator", () => {
  it("generates valid 26-char Crockford Base32 ULIDs", () => {
    const a = createUlid(1700000000000);
    const b = createUlid(1700000001000);
    expect(isValidUlid(a)).toBe(true);
    expect(isValidUlid(b)).toBe(true);
    expect(a < b).toBe(true);
  });
});
