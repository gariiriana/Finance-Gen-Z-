import { formatRupiah, formatSignedRupiah } from "@fgzm/shared";

export type MoneySize = "sm" | "md" | "lg" | "hero";
export type MoneyKind = "neutral" | "income" | "expense" | "transfer";

export interface MoneyTextProps {
  amount: number;
  kind?: MoneyKind;
  size?: MoneySize;
  align?: "left" | "right";
}

const SIZE_MAP: Record<MoneySize, { fontSize: string; fontWeight: number }> = {
  sm: { fontSize: "var(--text-sm)", fontWeight: 500 },
  md: { fontSize: "var(--text-base)", fontWeight: 600 },
  lg: { fontSize: "var(--text-lg)", fontWeight: 600 },
  hero: { fontSize: "var(--text-xl)", fontWeight: 600 },
};

export function MoneyText({
  amount,
  kind = "neutral",
  size = "md",
  align = "right",
}: MoneyTextProps) {
  const formatted = kind === "neutral" ? formatRupiah(amount) : formatSignedRupiah(amount, kind);
  const color =
    kind === "income" ? "var(--income)" : kind === "expense" ? "var(--expense)" : "var(--text)";

  return (
    <span
      className="tabular-nums"
      style={{
        ...SIZE_MAP[size],
        color,
        display: "inline-block",
        textAlign: align,
      }}
    >
      {formatted}
    </span>
  );
}
