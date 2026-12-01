import { RECEIPT_MAX_PER_USER, formatShortDateId, toLocalDateWib } from "@fgzm/shared";
import { useState } from "react";
import { AppShell, EmptyState, MeterBar, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalReceiptIndexRow } from "../../sync/db.js";
import { useSyncStore } from "../../sync/engine.js";
import { useLocalReceipts } from "../../sync/useSyncData.js";
import { useAuth } from "../auth/AuthProvider.js";
import { ReceiptThumbnail } from "./ReceiptThumbnail.js";
import { ReceiptViewer } from "./ReceiptViewer.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface ReceiptsGalleryPageProps {
  theme?: "light" | "dark";
  onOpenAddTx: () => void;
}

export function ReceiptsGalleryPage({ theme = "light", onOpenAddTx }: ReceiptsGalleryPageProps) {
  const { me, getIdToken } = useAuth();
  const userId = me?.id;
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  const { receipts } = useLocalReceipts(userId);
  const [selected, setSelected] = useState<LocalReceiptIndexRow | null>(null);
  const [nowCutoff] = useState<number>(() => Date.now() + SEVEN_DAYS_MS);

  const expiring = receipts.filter((r) => r.expiresAt <= nowCutoff);
  const earliestExpiry = expiring.length > 0 ? Math.min(...expiring.map((r) => r.expiresAt)) : null;

  return (
    <AppShell
      title={ID_TEXT.receipts.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAddTx}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        {earliestExpiry !== null ? (
          <StatusNotice
            tone="warn"
            message={ID_TEXT.receipts.expiringBanner(
              expiring.length,
              formatShortDateId(toLocalDateWib(earliestExpiry)),
            )}
          />
        ) : null}

        <div
          style={{
            padding: "14px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <MeterBar
            label={ID_TEXT.receipts.quotaBadge(receipts.length, RECEIPT_MAX_PER_USER)}
            value={receipts.length}
            max={RECEIPT_MAX_PER_USER}
          />
        </div>

        {receipts.length === 0 ? (
          <EmptyState
            message={ID_TEXT.receipts.emptyGallery}
            actionLabel={ID_TEXT.common.exampleEmptyAction}
            onAction={onOpenAddTx}
          />
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
              gap: "10px",
            }}
          >
            {receipts.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: "10px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <ReceiptThumbnail
                  receiptId={item.id}
                  getToken={getIdToken}
                  size={120}
                  onClick={() => {
                    setSelected(item);
                  }}
                />
                <span
                  style={{
                    fontSize: "var(--text-xs)",
                    color: "var(--text-2)",
                    textAlign: "center",
                  }}
                >
                  {ID_TEXT.receipts.expiresAtLabel(
                    formatShortDateId(toLocalDateWib(item.expiresAt)),
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {userId ? (
        <ReceiptViewer
          open={selected !== null}
          userId={userId}
          receipt={selected}
          totalUsed={receipts.length}
          getToken={getIdToken}
          onClose={() => {
            setSelected(null);
          }}
        />
      ) : null}
    </AppShell>
  );
}
