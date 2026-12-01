import { X } from "lucide-react";
import { useEffect, useId, type ReactNode } from "react";
import { ID_TEXT } from "../../i18n/id.js";

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

export function BottomSheet({ open, onClose, title, children }: BottomSheetProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fgzm-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby={titleId} className="fgzm-sheet">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            paddingBottom: "12px",
            marginBottom: "12px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <h2
            id={titleId}
            style={{
              margin: 0,
              fontSize: "var(--text-lg)",
              fontWeight: 600,
              color: "var(--text)",
            }}
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label={ID_TEXT.common.close}
            onClick={onClose}
            style={{
              minWidth: "var(--touch-min)",
              minHeight: "var(--touch-min)",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
