const idNumberFormat = new Intl.NumberFormat("id-ID");

export const UNICODE_MINUS = "\u2212";

/**
 * Ensures monetary values are safe integers (Rupiah without decimals).
 */
export function assertIntegerRupiah(value: number, field = "amount"): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Expected integer Rupiah for ${field}, received ${String(value)}`);
  }
  return value;
}

/**
 * Formats an integer Rupiah amount, e.g. 7000000 -> "Rp7.000.000".
 * Negative values use Unicode minus U+2212, e.g. -45000 -> "−Rp45.000".
 */
export function formatRupiah(amount: number): string {
  assertIntegerRupiah(amount);
  if (amount < 0) {
    return `${UNICODE_MINUS}Rp${idNumberFormat.format(Math.abs(amount))}`;
  }
  return `Rp${idNumberFormat.format(amount)}`;
}

/**
 * Formats a signed transaction amount according to transaction type.
 */
export function formatSignedRupiah(
  amount: number,
  type: "income" | "expense" | "transfer",
): string {
  assertIntegerRupiah(amount);
  const absFormatted = idNumberFormat.format(Math.abs(amount));
  if (type === "income") {
    return `+Rp${absFormatted}`;
  }
  if (type === "expense") {
    return `${UNICODE_MINUS}Rp${absFormatted}`;
  }
  return `Rp${absFormatted}`;
}

/**
 * Formats compact Rupiah labels for chart axes and summaries, e.g. "7,0 jt", "850 rb".
 */
export function formatCompactRupiah(amount: number): string {
  assertIntegerRupiah(amount);
  const sign = amount < 0 ? UNICODE_MINUS : "";
  const abs = Math.abs(amount);

  if (abs >= 1_000_000_000) {
    const val = (abs / 1_000_000_000).toFixed(1).replace(".", ",");
    return `${sign}${val} M`;
  }
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(1).replace(".", ",");
    return `${sign}${val} jt`;
  }
  if (abs >= 1_000) {
    const val = Math.round(abs / 1_000);
    return `${sign}${idNumberFormat.format(val)} rb`;
  }
  return `${sign}${idNumberFormat.format(abs)}`;
}
