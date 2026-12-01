export const LIGHT_TOKENS = {
  bg: "#FBF8F4",
  surface: "#FFFFFF",
  surface2: "#F4EFE9",
  border: "#E9E1D8",
  borderStrong: "#D6CABD",
  text: "#1F1716",
  text2: "#6B5E59",
  text3: "#8F817B",
  brand: "#B3343A",
  brandHover: "#96282F",
  brandDeep: "#7B1F24",
  brandSoft: "#F9E7E4",
  onBrand: "#FFFFFF",
  coral: "#DD7568",
  income: "#227252",
  expense: "#1F1716",
  bar: "#3F3532",
  warn: "#9A5B00",
  warnSoft: "#FBF0DC",
  danger: "#8F1820",
  dangerSoft: "#FBE9E8",
  partner: "#3F5482",
  focus: "#B3343A",
} as const;

export const DARK_TOKENS = {
  bg: "#151110",
  surface: "#1E1918",
  surface2: "#2A2321",
  border: "#382F2C",
  borderStrong: "#4A3F3B",
  text: "#F3ECE8",
  text2: "#B9ACA6",
  text3: "#8A7D77",
  brand: "#E8726A",
  brandHover: "#F08880",
  brandDeep: "#C04143",
  brandSoft: "#3A1E1C",
  onBrand: "#1A0D0C",
  coral: "#E3AE98",
  income: "#6CC3A0",
  expense: "#F3ECE8",
  bar: "#D9CFCA",
  warn: "#E8A33D",
  warnSoft: "#33260F",
  danger: "#FF8A80",
  dangerSoft: "#3A1A18",
  partner: "#9DB0DC",
  focus: "#E8726A",
} as const;

export interface CategoryColor {
  readonly id: string;
  readonly label: string;
  readonly light: string;
  readonly dark: string;
}

export const CATEGORY_PALETTE: readonly CategoryColor[] = [
  { id: "wine", label: "Wine", light: "#7B1F24", dark: "#E07A7F" },
  { id: "terracotta", label: "Terakota", light: "#B4533F", dark: "#E08B78" },
  { id: "ochre", label: "Kuning Tua", light: "#B7791F", dark: "#E0AA4E" },
  { id: "olive", label: "Zaitun", light: "#6F7A3A", dark: "#A5B368" },
  { id: "teal", label: "Teal", light: "#2F7A72", dark: "#5CB8AE" },
  { id: "slate-blue", label: "Biru Batu", light: "#4A5F8C", dark: "#859FD4" },
  { id: "plum", label: "Plum", light: "#7A4A7E", dark: "#C088C4" },
  { id: "brown", label: "Cokelat", light: "#7A5A48", dark: "#BA9783" },
] as const;

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Computes WCAG 2.x relative luminance for a 6-digit hex color.
 */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/**
 * Computes WCAG 2.x contrast ratio between two hex colors (1 to 21).
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}
