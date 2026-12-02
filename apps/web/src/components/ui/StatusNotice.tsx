import { AlertTriangle, Eye, Info } from "lucide-react";
import type { ReactNode } from "react";
import { ID_TEXT } from "../../i18n/id.js";

export type NoticeTone = "partner" | "warn" | "danger" | "neutral";

export interface StatusNoticeProps {
  tone: NoticeTone;
  message: string;
  action?: ReactNode;
}

export function StatusNotice({ tone, message, action }: StatusNoticeProps) {
  const styles: Record<NoticeTone, { bg: string; border: string; fg: string }> = {
    partner: {
      bg: "var(--surface)",
      border: "var(--partner)",
      fg: "var(--partner)",
    },
    warn: {
      bg: "var(--warn-soft)",
      border: "var(--warn)",
      fg: "var(--warn)",
    },
    danger: {
      bg: "var(--danger-soft)",
      border: "var(--danger)",
      fg: "var(--danger)",
    },
    neutral: {
      bg: "var(--surface-2)",
      border: "var(--border)",
      fg: "var(--text-2)",
    },
  };

  const current = styles[tone];
  const Icon = tone === "partner" ? Eye : tone === "neutral" ? Info : AlertTriangle;

  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        padding: "10px 12px",
        backgroundColor: current.bg,
        border: `1px solid var(--border)`,
        borderLeft: `4px solid ${current.border}`,
        borderRadius: "var(--radius)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
        <Icon
          size={18}
          strokeWidth={1.75}
          color={current.fg}
          aria-hidden="true"
          style={{ flexShrink: 0 }}
        />
        <span style={{ fontSize: "var(--text-sm)", color: "var(--text)", fontWeight: 500 }}>
          {message}
        </span>
      </div>
      {action ? <div style={{ flexShrink: 0 }}>{action}</div> : null}
    </div>
  );
}

export type SyncStatus = "saving" | "saved" | "offline";

export function SyncIndicator({
  status,
  pendingCount = 0,
}: {
  status: SyncStatus;
  pendingCount?: number;
}) {
  const dotColor =
    status === "saved" ? "var(--income)" : status === "offline" ? "var(--warn)" : "var(--text-3)";

  const text =
    status === "saved"
      ? ID_TEXT.sync.saved
      : status === "offline"
        ? ID_TEXT.sync.offlinePending(pendingCount)
        : ID_TEXT.sync.saving;

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "var(--text-xs)",
        color: "var(--text-2)",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: "8px",
          height: "8px",
          borderRadius: "50%",
          backgroundColor: dotColor,
        }}
      />
      <span>{text}</span>
    </span>
  );
}
