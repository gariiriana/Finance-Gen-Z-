import { describe, expect, it } from "vitest";
import {
  AI_NAME,
  APP_NAME,
  PARTNER_FEATURE,
  RECEIPT_MAX_PER_USER,
  RECEIPT_RETENTION_DAYS,
  SHARD_COUNT,
  SHORT_NAME,
  TAGLINE,
  computeShard,
  fnv1a32,
} from "../src/index.js";

describe("shared brand and constants", () => {
  it("matches locked product naming and limits", () => {
    expect(APP_NAME).toBe("Finance Gen Z&M");
    expect(SHORT_NAME).toBe("Gen Z&M");
    expect(SHORT_NAME.length).toBeLessThanOrEqual(12);
    expect(AI_NAME).toBe("Tanya Z&M");
    expect(PARTNER_FEATURE).toBe("Mode Berdua");
    expect(TAGLINE).toBe("Semua ada jatahnya.");
    expect(RECEIPT_MAX_PER_USER).toBe(20);
    expect(RECEIPT_RETENTION_DAYS).toBe(90);
    expect(SHARD_COUNT).toBe(4);
  });

  it("assigns deterministic shards in valid range", () => {
    const a = computeShard("uid-abc-123");
    const b = computeShard("uid-abc-123");
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(SHARD_COUNT);
    expect(fnv1a32("test")).toBe(fnv1a32("test"));
  });
});
