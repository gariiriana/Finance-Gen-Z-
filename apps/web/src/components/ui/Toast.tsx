import { X } from "lucide-react";
import { ID_TEXT } from "../../i18n/id.js";

export interface ToastProps {
  open: boolean;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
}

export function Toast({ open, message, actionLabel, onAction, onDismiss }: ToastProps) {
  if (!open) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        left: "50%",
        bottom: "84px",
        transform: "translateX(-50%)",
        zIndex: 50,
        width: "min(calc(100% - 32px), 420px)",
        backgroundColor: "var(--text)",
        color: "var(--bg)",
        borderRadius: "var(--radius)",
        padding: "8px 12px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
      }}
    >
      <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>{message}</span>
      <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            style={{
              minHeight: "var(--touch-min)",
              padding: "0 10px",
              border: 0,
              background: "transparent",
              color: "var(--coral)",
              fontWeight: 600,
              fontSize: "var(--text-sm)",
              cursor: "pointer",
              borderRadius: "var(--radius-sm)",
            }}
          >
            {actionLabel}
          </button>
        ) : null}
        <button
          type="button"
          aria-label={ID_TEXT.common.close}
          onClick={onDismiss}
          style={{
            minWidth: "var(--touch-min)",
            minHeight: "var(--touch-min)",
            border: 0,
            background: "transparent",
            color: "var(--bg)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            borderRadius: "var(--radius-sm)",
          }}
        >
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
