import { formatRupiah } from "@fgzm/shared";
import { AlertTriangle } from "lucide-react";
import { ID_TEXT } from "../../i18n/id.js";

export interface ProgressBarProps {
  label: string;
  allocated: number;
  spent: number;
  color?: string;
}

export function ProgressBar({ label, allocated, spent, color }: ProgressBarProps) {
  const ratio = allocated > 0 ? spent / allocated : spent > 0 ? 1.1 : 0;
  const pct = Math.round(ratio * 100);
  const clampedPct = Math.min(100, Math.max(0, pct));
  const isOver = allocated > 0 ? spent > allocated : spent > 0;
  const isWarn = !isOver && pct >= 80;
  const overAmount = Math.max(0, spent - allocated);

  const barColor = isOver ? "var(--danger)" : isWarn ? "var(--warn)" : (color ?? "var(--bar)");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: "8px",
        }}
      >
        <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
          {label}
        </span>
        <span
          className="tabular-nums"
          style={{
            fontSize: "var(--text-sm)",
            fontWeight: 600,
            color: isOver ? "var(--danger)" : isWarn ? "var(--warn)" : "var(--text-2)",
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
          }}
        >
          {isOver ? (
            <>
              <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{ID_TEXT.devUi.budgetOverText(formatRupiah(overAmount))}</span>
            </>
          ) : isWarn ? (
            <>
              <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{`${String(pct)}%`}</span>
            </>
          ) : (
            <span>{`${String(pct)}%`}</span>
          )}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{
          width: "100%",
          height: "8px",
          borderRadius: "var(--radius-sm)",
          backgroundColor: "var(--surface-2)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${String(clampedPct)}%`,
            height: "100%",
            backgroundColor: barColor,
            borderRadius: "var(--radius-sm)",
            transition: "width var(--motion-fast) ease-out",
          }}
        />
      </div>
    </div>
  );
}

export function MeterBar({ label, value, max }: { label: string; value: number; max: number }) {
  const safeMax = Math.max(1, max);
  const clamped = Math.min(100, Math.max(0, Math.round((value / safeMax) * 100)));
  const isFull = value >= max;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
        {label}
      </span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        style={{
          width: "100%",
          height: "8px",
          borderRadius: "var(--radius-sm)",
          backgroundColor: "var(--surface-2)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${String(clamped)}%`,
            height: "100%",
            backgroundColor: isFull ? "var(--warn)" : "var(--brand)",
            borderRadius: "var(--radius-sm)",
            transition: "width var(--motion-fast) ease-out",
          }}
        />
      </div>
    </div>
  );
}
