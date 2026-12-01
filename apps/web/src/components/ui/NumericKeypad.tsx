import { MAX_TRANSACTION_AMOUNT } from "@fgzm/shared";
import { Delete } from "lucide-react";
import { ID_TEXT } from "../../i18n/id.js";

export interface NumericKeypadProps {
  value: number;
  onChange: (nextValue: number) => void;
  maxValue?: number;
}

const KEYS: readonly string[] = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  ID_TEXT.keypad.thousand,
  ID_TEXT.keypad.zero,
  "BACKSPACE",
];

export function NumericKeypad({
  value,
  onChange,
  maxValue = MAX_TRANSACTION_AMOUNT,
}: NumericKeypadProps) {
  function handlePress(key: string): void {
    const safeCurrent = Math.max(0, Math.trunc(value));
    if (key === "BACKSPACE") {
      const next = Math.floor(safeCurrent / 10);
      onChange(next);
      return;
    }

    const currentStr = safeCurrent === 0 ? "" : String(safeCurrent);
    const nextStr = `${currentStr}${key}`;
    const parsed = Number.parseInt(nextStr, 10);
    if (!Number.isSafeInteger(parsed) || parsed > maxValue) {
      return;
    }
    onChange(parsed);
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
        gap: "8px",
      }}
    >
      {KEYS.map((key) => {
        const isBackspace = key === "BACKSPACE";
        return (
          <button
            key={key}
            type="button"
            aria-label={isBackspace ? ID_TEXT.keypad.backspaceLabel : key}
            onClick={() => {
              handlePress(key);
            }}
            className="tabular-nums"
            style={{
              minHeight: "48px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: isBackspace ? "var(--surface-2)" : "var(--surface)",
              color: "var(--text)",
              fontSize: "var(--text-lg)",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            {isBackspace ? <Delete size={20} strokeWidth={1.75} aria-hidden="true" /> : key}
          </button>
        );
      })}
    </div>
  );
}
