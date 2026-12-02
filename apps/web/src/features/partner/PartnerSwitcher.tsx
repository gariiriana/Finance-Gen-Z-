import { Button, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { usePartner } from "./PartnerContext.js";

export function PartnerSwitcher() {
  const { state, mode, setMode, isOnline } = usePartner();
  const partner = state?.partner;

  if (!partner) {
    return null;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <div
        role="tablist"
        aria-label={ID_TEXT.partner.pageTitle}
        style={{
          display: "inline-grid",
          gridTemplateColumns: "1fr 1fr",
          padding: "3px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface-2)",
          gap: "4px",
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "mine"}
          onClick={() => {
            setMode("mine");
          }}
          style={{
            minHeight: "var(--touch-min)",
            padding: "0 14px",
            borderRadius: "var(--radius-sm)",
            border: 0,
            backgroundColor: mode === "mine" ? "var(--surface)" : "transparent",
            color: mode === "mine" ? "var(--text)" : "var(--text-2)",
            fontWeight: mode === "mine" ? 600 : 500,
            fontSize: "var(--text-sm)",
            cursor: "pointer",
          }}
        >
          {ID_TEXT.partner.switchMine}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === "partner"}
          onClick={() => {
            setMode("partner");
          }}
          style={{
            minHeight: "var(--touch-min)",
            padding: "0 14px",
            borderRadius: "var(--radius-sm)",
            border: 0,
            backgroundColor: mode === "partner" ? "var(--partner)" : "transparent",
            color: mode === "partner" ? "#ffffff" : "var(--text-2)",
            fontWeight: mode === "partner" ? 600 : 500,
            fontSize: "var(--text-sm)",
            cursor: "pointer",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {partner.displayName}
        </button>
      </div>

      {mode === "partner" ? (
        <StatusNotice
          tone="partner"
          message={ID_TEXT.partner.viewingBanner(partner.handle)}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setMode("mine");
              }}
            >
              {ID_TEXT.partner.backToMine}
            </Button>
          }
        />
      ) : null}

      {mode === "partner" && !isOnline ? (
        <StatusNotice tone="warn" message={ID_TEXT.partner.offlineNotice} />
      ) : null}
    </div>
  );
}
