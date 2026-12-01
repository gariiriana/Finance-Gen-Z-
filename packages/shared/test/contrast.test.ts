import { describe, expect, it } from "vitest";
import { CATEGORY_PALETTE, DARK_TOKENS, LIGHT_TOKENS, contrastRatio } from "../src/index.js";

describe("WCAG 2.x contrast compliance (PRD §10.2)", () => {
  it("meets AA >= 4.5:1 for all text and semantic tokens in light theme", () => {
    expect(contrastRatio(LIGHT_TOKENS.text, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.text2, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.brand, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.onBrand, LIGHT_TOKENS.brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.income, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.warn, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.danger, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_TOKENS.partner, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    // Placeholder / disabled text-3 >= 3.0:1
    expect(contrastRatio(LIGHT_TOKENS.text3, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(3.0);
  });

  it("meets AA >= 4.5:1 for all text and semantic tokens in dark theme", () => {
    expect(contrastRatio(DARK_TOKENS.text, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.text2, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.brand, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.onBrand, DARK_TOKENS.brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.income, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.warn, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.danger, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_TOKENS.partner, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
    // Placeholder / disabled text-3 >= 3.0:1
    expect(contrastRatio(DARK_TOKENS.text3, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(3.0);
  });

  it("ensures all 8 category colors meet >= 3.0:1 on both themes and avoid brand red", () => {
    expect(CATEGORY_PALETTE).toHaveLength(8);
    for (const color of CATEGORY_PALETTE) {
      expect(color.light.toUpperCase()).not.toBe(LIGHT_TOKENS.brand.toUpperCase());
      expect(color.dark.toUpperCase()).not.toBe(DARK_TOKENS.brand.toUpperCase());
      expect(contrastRatio(color.light, LIGHT_TOKENS.surface)).toBeGreaterThanOrEqual(3.0);
      expect(contrastRatio(color.dark, DARK_TOKENS.surface)).toBeGreaterThanOrEqual(3.0);
    }
  });
});
