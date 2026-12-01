import { Button } from "./Button.js";

export interface EmptyStateProps {
  message: string;
  actionLabel: string;
  onAction: () => void;
}

export function EmptyState({ message, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div
      style={{
        padding: "24px 16px",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius)",
        backgroundColor: "var(--surface)",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: "12px",
      }}
    >
      <p style={{ margin: 0, fontSize: "var(--text-base)", color: "var(--text-2)" }}>{message}</p>
      <Button variant="primary" onClick={onAction}>
        {actionLabel}
      </Button>
    </div>
  );
}
