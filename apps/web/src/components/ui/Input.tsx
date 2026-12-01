import { AlertCircle } from "lucide-react";
import { useId, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helperText?: string | undefined;
  errorText?: string | undefined;
  warnText?: string | undefined;
}

export function Input({ label, helperText, errorText, warnText, id, style, ...props }: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  const borderColor = errorText
    ? "var(--danger)"
    : warnText
      ? "var(--warn)"
      : "var(--border-strong)";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <label
        htmlFor={inputId}
        style={{
          fontSize: "var(--text-sm)",
          fontWeight: 500,
          color: "var(--text)",
        }}
      >
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={errorText ? true : undefined}
        style={{
          minHeight: "var(--touch-min)",
          padding: "10px 12px",
          fontSize: "var(--text-base)",
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          border: `1px solid ${borderColor}`,
          borderBottomWidth: errorText || warnText ? "2px" : "1px",
          borderRadius: "var(--radius)",
          width: "100%",
          ...style,
        }}
        {...props}
      />
      {errorText ? (
        <span
          role="alert"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "var(--text-xs)",
            color: "var(--danger)",
            fontWeight: 500,
          }}
        >
          <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>{errorText}</span>
        </span>
      ) : warnText ? (
        <span
          style={{
            fontSize: "var(--text-xs)",
            color: "var(--warn)",
            fontWeight: 500,
          }}
        >
          {warnText}
        </span>
      ) : helperText ? (
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>{helperText}</span>
      ) : null}
    </div>
  );
}
