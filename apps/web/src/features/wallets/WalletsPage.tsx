import { CATEGORY_PALETTE, MAX_TRANSACTION_AMOUNT } from "@fgzm/shared";
import { Archive, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  AppShell,
  BottomSheet,
  Button,
  EmptyState,
  Input,
  MoneyText,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalWalletRow } from "../../sync/db.js";
import { triggerServerRebuild, useSyncStore } from "../../sync/engine.js";
import { useLocalWallets } from "../../sync/useSyncData.js";
import { deleteWalletLocal, upsertWalletLocal } from "../../sync/writer.js";
import { useAuth } from "../auth/AuthProvider.js";

type WalletKind = "cash" | "bank" | "ewallet" | "other";

export interface WalletsPageProps {
  theme?: "light" | "dark";
  onOpenAddTx: () => void;
}

function WalletSheetBody({
  userId,
  editing,
  nextSort,
  onClose,
}: {
  userId: string;
  editing: LocalWalletRow | null;
  nextSort: number;
  onClose: () => void;
}) {
  const [name, setName] = useState<string>(editing?.name ?? "");
  const [type, setType] = useState<WalletKind>(
    editing?.type === "bank" || editing?.type === "ewallet" || editing?.type === "other"
      ? editing.type
      : "cash",
  );
  const [openingBalance, setOpeningBalance] = useState<number>(editing?.openingBalance ?? 0);
  const [color, setColor] = useState<string>(
    editing?.color ?? CATEGORY_PALETTE[0]?.light ?? "#7B1F24",
  );
  const [hiddenFromPartner, setHiddenFromPartner] = useState<boolean>(
    editing ? editing.hiddenFromPartner === 1 : false,
  );
  const archived = editing ? editing.archived === 1 : false;
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  function handleDigits(raw: string): void {
    const digits = raw.replace(/\D+/g, "");
    if (!digits) {
      setOpeningBalance(0);
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (Number.isSafeInteger(parsed) && parsed <= MAX_TRANSACTION_AMOUNT) {
      setOpeningBalance(parsed);
    }
  }

  async function handleSave(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError(ID_TEXT.wallets.nameError);
      return;
    }

    setSubmitting(true);
    try {
      await upsertWalletLocal(userId, {
        ...(editing ? { id: editing.id } : {}),
        name: trimmed,
        type,
        openingBalance,
        color,
        hiddenFromPartner,
        archived,
        sort: editing?.sort ?? nextSort,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan dompet.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleArchive(): Promise<void> {
    if (!editing) return;
    setSubmitting(true);
    try {
      await upsertWalletLocal(userId, {
        id: editing.id,
        name: editing.name,
        type,
        openingBalance: editing.openingBalance,
        color,
        hiddenFromPartner,
        archived: !archived,
        sort: editing.sort,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengubah status dompet.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!editing) return;
    setError(null);
    setSubmitting(true);
    try {
      await deleteWalletLocal(userId, editing.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dompet gagal dihapus.");
    } finally {
      setSubmitting(false);
    }
  }

  const walletTypes: { id: WalletKind; label: string }[] = [
    { id: "cash", label: ID_TEXT.wallets.types.cash },
    { id: "bank", label: ID_TEXT.wallets.types.bank },
    { id: "ewallet", label: ID_TEXT.wallets.types.ewallet },
    { id: "other", label: ID_TEXT.wallets.types.other },
  ];

  return (
    <form
      onSubmit={(e) => {
        void handleSave(e);
      }}
      style={{ display: "flex", flexDirection: "column", gap: "14px" }}
    >
      {error ? <StatusNotice tone="danger" message={error} /> : null}

      <Input
        label={ID_TEXT.wallets.nameLabel}
        placeholder={ID_TEXT.wallets.namePlaceholder}
        value={name}
        maxLength={40}
        onChange={(e) => {
          setName(e.target.value);
        }}
      />

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
          {ID_TEXT.wallets.typeLabel}
        </span>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: "8px",
          }}
        >
          {walletTypes.map((item) => {
            const active = type === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setType(item.id);
                }}
                style={{
                  minHeight: "var(--touch-min)",
                  borderRadius: "var(--radius)",
                  border: active ? "1px solid var(--brand)" : "1px solid var(--border)",
                  backgroundColor: active ? "var(--brand-soft)" : "var(--surface)",
                  color: active ? "var(--brand)" : "var(--text)",
                  fontSize: "var(--text-sm)",
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <Input
        label={ID_TEXT.wallets.openingBalanceLabel}
        inputMode="numeric"
        value={String(openingBalance)}
        onChange={(e) => {
          handleDigits(e.target.value);
        }}
      />

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
          {ID_TEXT.wallets.colorLabel}
        </span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {CATEGORY_PALETTE.map((swatch) => {
            const selected = color === swatch.light;
            return (
              <button
                key={swatch.id}
                type="button"
                aria-label={`Pilih warna ${swatch.label}`}
                aria-pressed={selected}
                onClick={() => {
                  setColor(swatch.light);
                }}
                style={{
                  minWidth: "var(--touch-min)",
                  minHeight: "var(--touch-min)",
                  borderRadius: "var(--radius)",
                  border: selected ? "2px solid var(--text)" : "1px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: "20px",
                    height: "20px",
                    borderRadius: "50%",
                    backgroundColor: swatch.light,
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>

      <label
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: "10px",
          padding: "10px 12px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface-2)",
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          checked={hiddenFromPartner}
          onChange={(e) => {
            setHiddenFromPartner(e.target.checked);
          }}
          style={{ width: "20px", height: "20px", marginTop: "2px", flexShrink: 0 }}
        />
        <span style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
            {ID_TEXT.wallets.hideFromPartnerLabel}
          </span>
          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            {ID_TEXT.wallets.hideFromPartnerHint}
          </span>
        </span>
      </label>

      <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "4px" }}>
        <Button type="submit" variant="primary" fullWidth disabled={submitting}>
          {ID_TEXT.common.save}
        </Button>

        {editing ? (
          <>
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled={submitting}
              icon={<Archive size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleToggleArchive();
              }}
            >
              {archived ? ID_TEXT.wallets.unarchiveButton : ID_TEXT.wallets.archiveButton}
            </Button>

            <Button
              type="button"
              variant="danger"
              fullWidth
              disabled={submitting}
              icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleDelete();
              }}
            >
              {ID_TEXT.common.deleteSpace}
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}

export function WalletsPage({ theme = "light", onOpenAddTx }: WalletsPageProps) {
  const { me, getIdToken } = useAuth();
  const userId = me?.id;
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  const [showArchived, setShowArchived] = useState<boolean>(false);
  const { wallets } = useLocalWallets(userId, showArchived);

  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [editing, setEditing] = useState<LocalWalletRow | null>(null);
  const [rebuilding, setRebuilding] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ tone: "neutral" | "danger"; message: string } | null>(
    null,
  );

  const activeBalance = wallets
    .filter((w) => w.archived === 0)
    .reduce((sum, w) => sum + w.balance, 0);

  async function handleRebuild(): Promise<void> {
    if (!userId) return;
    setNotice(null);
    setRebuilding(true);
    try {
      await triggerServerRebuild(userId, getIdToken);
      setNotice({ tone: "neutral", message: ID_TEXT.wallets.rebuildSuccess });
    } catch (err) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menghitung ulang saldo.",
      });
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <AppShell
      title={ID_TEXT.wallets.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAddTx}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {notice ? <StatusNotice tone={notice.tone} message={notice.message} /> : null}

        <div
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)", fontWeight: 500 }}>
              {ID_TEXT.wallets.totalBalanceLabel}
            </span>
            <MoneyText amount={activeBalance} size="hero" align="left" />
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <Button
              variant="secondary"
              disabled={rebuilding}
              icon={<RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleRebuild();
              }}
            >
              {rebuilding ? ID_TEXT.wallets.rebuildingLabel : ID_TEXT.wallets.rebuildButton}
            </Button>

            <Button
              variant="primary"
              icon={<Plus size={16} strokeWidth={2} aria-hidden="true" />}
              onClick={() => {
                setEditing(null);
                setSheetOpen(true);
              }}
            >
              {ID_TEXT.wallets.addWalletButton}
            </Button>
          </div>
        </div>

        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            minHeight: "var(--touch-min)",
            cursor: "pointer",
            fontSize: "var(--text-sm)",
            color: "var(--text-2)",
          }}
        >
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => {
              setShowArchived(e.target.checked);
            }}
            style={{ width: "18px", height: "18px" }}
          />
          <span>{ID_TEXT.wallets.showArchived}</span>
        </label>

        {wallets.length === 0 ? (
          <EmptyState
            message={ID_TEXT.wallets.emptyMessage}
            actionLabel={ID_TEXT.wallets.addWalletButton}
            onAction={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
          />
        ) : (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius)",
              backgroundColor: "var(--surface)",
              overflow: "hidden",
            }}
          >
            {wallets.map((w, idx) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  setEditing(w);
                  setSheetOpen(true);
                }}
                style={{
                  width: "100%",
                  minHeight: "60px",
                  padding: "12px 14px",
                  border: 0,
                  borderTop: idx > 0 ? "1px solid var(--border)" : "none",
                  backgroundColor: "transparent",
                  color: "var(--text)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: "12px",
                      height: "12px",
                      borderRadius: "50%",
                      backgroundColor: w.color,
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: "var(--text-base)" }}>{w.name}</div>
                    <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                      {
                        ID_TEXT.wallets.types[
                          w.type === "bank" || w.type === "ewallet" || w.type === "other"
                            ? w.type
                            : "cash"
                        ]
                      }
                      {w.hiddenFromPartner === 1 ? ` · ${ID_TEXT.wallets.hiddenPartnerBadge}` : ""}
                      {w.archived === 1 ? ` · ${ID_TEXT.wallets.archivedBadge}` : ""}
                    </div>
                  </div>
                </div>
                <MoneyText amount={w.balance} size="lg" />
              </button>
            ))}
          </div>
        )}
      </div>

      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
        }}
        title={editing ? ID_TEXT.wallets.editWalletTitle : ID_TEXT.wallets.newWalletTitle}
      >
        {sheetOpen && userId ? (
          <WalletSheetBody
            key={editing?.id ?? "new"}
            userId={userId}
            editing={editing}
            nextSort={wallets.length}
            onClose={() => {
              setSheetOpen(false);
            }}
          />
        ) : null}
      </BottomSheet>
    </AppShell>
  );
}
