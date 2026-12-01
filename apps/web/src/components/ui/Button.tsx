import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  fullWidth?: boolean;
  icon?: ReactNode;
}

const VARIANT_STYLES: Record<ButtonVariant, React.CSSProperties> = {
  primary: {
    backgroundColor: "var(--brand)",
    color: "var(--on-brand)",
    border: "1px solid var(--brand)",
  },
  secondary: {
    backgroundColor: "var(--surface)",
    color: "var(--text)",
    border: "1px solid var(--border-strong)",
  },
  ghost: {
    backgroundColor: "transparent",
    color: "var(--brand)",
    border: "1px solid transparent",
  },
  danger: {
    backgroundColor: "var(--danger-soft)",
    color: "var(--danger)",
    border: "1px solid var(--danger)",
  },
};

export function Button({
  variant = "primary",
  fullWidth = false,
  icon,
  children,
  style,
  type = "button",
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      style={{
        ...VARIANT_STYLES[variant],
        minHeight: "var(--touch-min)",
        padding: "0 16px",
        borderRadius: "var(--radius)",
        fontSize: "var(--text-base)",
        fontWeight: 600,
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "8px",
        width: fullWidth ? "100%" : undefined,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        transition:
          "background-color var(--motion-fast) ease-out, opacity var(--motion-fast) ease-out",
        ...style,
      }}
      {...props}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}
