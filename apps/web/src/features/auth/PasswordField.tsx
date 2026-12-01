import { AlertCircle, Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import { ID_TEXT } from "../../i18n/id.js";
import { evaluatePasswordStrength } from "./authErrors.js";

export interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  showStrength?: boolean;
  errorText?: string;
}

export function PasswordField({
  label,
  value,
  onChange,
  placeholder = ID_TEXT.auth.passwordPlaceholder,
  autoComplete = "current-password",
  showStrength = false,
  errorText,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const inputId = useId();
  const strength = showStrength && value.length > 0 ? evaluatePasswordStrength(value) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <label
        htmlFor={inputId}
        style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}
      >
        {label}
      </label>
      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
        <input
          id={inputId}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={errorText ? true : undefined}
          style={{
            minHeight: "var(--touch-min)",
            padding: "10px 48px 10px 12px",
            fontSize: "var(--text-base)",
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            border: `1px solid ${errorText ? "var(--danger)" : "var(--border-strong)"}`,
            borderRadius: "var(--radius)",
            width: "100%",
          }}
        />
        <button
          type="button"
          aria-label={visible ? ID_TEXT.auth.hidePassword : ID_TEXT.auth.showPassword}
          onClick={() => {
            setVisible((v) => !v);
          }}
          style={{
            position: "absolute",
            right: "2px",
            minWidth: "40px",
            minHeight: "40px",
            border: 0,
            background: "transparent",
            color: "var(--text-2)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            borderRadius: "var(--radius-sm)",
          }}
        >
          {visible ? (
            <EyeOff size={18} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Eye size={18} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>

      {strength ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div
            style={{
              flex: 1,
              height: "6px",
              borderRadius: "var(--radius-sm)",
              backgroundColor: "var(--surface-2)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${String(strength.percent)}%`,
                height: "100%",
                backgroundColor: strength.color,
              }}
            />
          </div>
          <span style={{ fontSize: "var(--text-xs)", color: strength.color, fontWeight: 600 }}>
            {strength.label}
          </span>
        </div>
      ) : null}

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
      ) : null}
    </div>
  );
}
