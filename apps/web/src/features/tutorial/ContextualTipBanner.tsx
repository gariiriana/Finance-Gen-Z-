import { useState } from "react";
import { X } from "lucide-react";
import { ID_TEXT } from "../../i18n/id.js";

export type ContextualTipSection = keyof typeof ID_TEXT.tutorial.contextualTips;

function getTipStorageKey(userId: string, section: ContextualTipSection): string {
  return `fgzm:tip-seen:${userId}:${section}`;
}

export interface ContextualTipBannerProps {
  userId: string;
  section: ContextualTipSection;
}

export function ContextualTipBanner({ userId, section }: ContextualTipBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (!userId || typeof window === "undefined") return false;
    return window.localStorage.getItem(getTipStorageKey(userId, section)) === "1";
  });

  if (dismissed || !userId) {
    return null;
  }

  const tip = ID_TEXT.tutorial.contextualTips[section];

  return (
    <aside
      role="region"
      aria-label={tip.title}
      style={{
        padding: "12px 14px",
        borderRadius: "var(--radius)",
        border: "1px solid var(--border)",
        backgroundColor: "var(--surface-2)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: "10px",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        <strong style={{ fontSize: "var(--text-sm)", color: "var(--text)" }}>{tip.title}</strong>
        <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>{tip.body}</p>
      </div>
      <button
        type="button"
        aria-label={`${ID_TEXT.tutorial.contextualDismiss} ${tip.title}`}
        onClick={() => {
          if (typeof window !== "undefined") {
            window.localStorage.setItem(getTipStorageKey(userId, section), "1");
          }
          setDismissed(true);
        }}
        style={{
          minWidth: "var(--touch-min)",
          minHeight: "var(--touch-min)",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          cursor: "pointer",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <X size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </aside>
  );
}
