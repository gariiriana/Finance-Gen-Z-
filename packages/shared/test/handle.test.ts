import { describe, expect, it } from "vitest";
import { validateHandle } from "../src/index.js";

describe("@ID handle validation (PRD F12)", () => {
  it("accepts valid handles and normalizes uppercase and leading @", () => {
    expect(validateHandle("Rina_25")).toEqual({ ok: true, handle: "rina_25" });
    expect(validateHandle("@budi.santoso")).toEqual({ ok: true, handle: "budi.santoso" });
  });

  it("rejects invalid length, leading digits, trailing separators, and consecutive separators", () => {
    expect(validateHandle("abc").ok).toBe(false);
    expect(validateHandle("a".repeat(21)).ok).toBe(false);
    expect(validateHandle("1budi").ok).toBe(false);
    expect(validateHandle("budi.").ok).toBe(false);
    expect(validateHandle("budi_").ok).toBe(false);
    expect(validateHandle("bu..di").ok).toBe(false);
    expect(validateHandle("bu._di").ok).toBe(false);
    expect(validateHandle("bu__di").ok).toBe(false);
  });

  it("rejects reserved and profanity handles", () => {
    const admin = validateHandle("admin");
    expect(admin.ok).toBe(false);
    if (!admin.ok) expect(admin.code).toBe("HANDLE_RESERVED");

    expect(validateHandle("financegenzm").ok).toBe(false);
    expect(validateHandle("goblok").ok).toBe(false);
  });
});
