import { BUDGET_POS_COLORS, RECEIPT_MAX_PER_USER } from "@fgzm/shared";
import { ArrowDown, ArrowUp, ChevronRight, Trash2, Wallet, Repeat, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { AppShell, Button, Input, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { ApiError, apiFetch } from "../../lib/api.js";
import type { LocalCategoryRow } from "../../sync/db.js";
import { triggerServerRebuild, useSyncStore } from "../../sync/engine.js";
import { useLocalCategories, useLocalReceipts } from "../../sync/useSyncData.js";
import { upsertCategoryLocal } from "../../sync/writer.js";
import { useAuth } from "../auth/AuthProvider.js";

export interface SettingsPageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
  onReplayTutorial: () => void;
}

export function SettingsPage({
  theme,
  onOpenAdd,
  onLongPressAdd,
  onReplayTutorial,
}: SettingsPageProps) {
  const {
    me,
    getIdToken,
    refreshMe,
    signOut,
    hasPasswordProvider,
    reauthenticatePassword,
    reauthenticateGoogle,
    deleteAccount,
  } = useAuth();
  const navigate = useNavigate();
  const userId = me?.id ?? "";
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  const { categories } = useLocalCategories(userId);
  const { receipts } = useLocalReceipts(userId);

  const [savingSetting, setSavingSetting] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "neutral" | "warn" | "danger";
    message: string;
  } | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [needReauth, setNeedReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  const totalReceiptBytes = receipts.reduce((sum, r) => sum + (r.bytes || 0), 0);
  const totalReceiptMb = (totalReceiptBytes / (1024 * 1024)).toFixed(2).replace(".", ",");

  const sortedCategories = [...categories]
    .filter((c) => c.deleted === 0)
    .sort((a, b) => a.archived - b.archived || a.sort - b.sort || a.name.localeCompare(b.name));

  async function patchSettings(patch: Record<string, unknown>, doneMsg?: string) {
    setSavingSetting(true);
    setNotice(null);
    try {
      await apiFetch("/api/me", getIdToken, {
        method: "PATCH",
        body: JSON.stringify({ settings: patch }),
      });
      await refreshMe();
      if (doneMsg) {
        setNotice({ tone: "neutral", message: doneMsg });
      }
    } catch (err: unknown) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : ID_TEXT.apiError,
      });
    } finally {
      setSavingSetting(false);
    }
  }

  async function updateCategoryFields(
    cat: LocalCategoryRow,
    patch: { color?: string; archived?: boolean; sort?: number },
  ) {
    if (!userId) return;
    const kind: "expense" | "income" = cat.kind === "income" ? "income" : "expense";
    await upsertCategoryLocal(userId, {
      id: cat.id,
      name: cat.name,
      kind,
      icon: cat.icon,
      color: patch.color ?? cat.color,
      archived: patch.archived ?? Boolean(cat.archived),
      sort: patch.sort ?? cat.sort,
    });
  }

  async function handleMoveCategory(cat: LocalCategoryRow, direction: -1 | 1) {
    if (!userId) return;
    const sameBucket = sortedCategories.filter((c) => c.archived === cat.archived);
    const idx = sameBucket.findIndex((c) => c.id === cat.id);
    const swapTarget = sameBucket[idx + direction];
    if (!swapTarget) return;

    const currentSort = cat.sort;
    const targetSort = swapTarget.sort === currentSort ? currentSort + direction : swapTarget.sort;

    await updateCategoryFields(cat, { sort: targetSort });
    await updateCategoryFields(swapTarget, { sort: currentSort });
  }

  async function handleClearAiHistory() {
    setSavingSetting(true);
    setNotice(null);
    try {
      await apiFetch("/api/ai/conversations", getIdToken, { method: "DELETE" });
      setNotice({ tone: "neutral", message: ID_TEXT.settings.clearChatDone });
    } catch (err: unknown) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : ID_TEXT.apiError,
      });
    } finally {
      setSavingSetting(false);
    }
  }

  async function handleServerRebuild() {
    if (!userId) return;
    setSavingSetting(true);
    setNotice(null);
    try {
      await triggerServerRebuild(userId, getIdToken);
      setNotice({ tone: "neutral", message: ID_TEXT.settings.rebuildDone });
    } catch (err: unknown) {
      setNotice({
        tone: "danger",
        message: err instanceof Error ? err.message : ID_TEXT.apiError,
      });
    } finally {
      setSavingSetting(false);
    }
  }

  async function handleConfirmDeleteAccount() {
    if (confirmText.trim() !== "HAPUS" || deleting) return;
    setDeleting(true);
    setNotice(null);
    try {
      if (needReauth && hasPasswordProvider && reauthPassword) {
        await reauthenticatePassword(reauthPassword);
      }
      await deleteAccount("HAPUS");
      void navigate("/masuk", { replace: true });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === "RECENT_AUTH_REQUIRED") {
        setNeedReauth(true);
        setNotice({ tone: "warn", message: err.message });
      } else {
        setNotice({
          tone: "danger",
          message: err instanceof Error ? err.message : ID_TEXT.apiError,
        });
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AppShell
      title={ID_TEXT.settings.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {notice ? <StatusNotice tone={notice.tone} message={notice.message} /> : null}

        {/* Appearance & Period */}
        <section
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
              {ID_TEXT.settings.themeLabel}
            </span>
            <select
              aria-label={ID_TEXT.settings.themeLabel}
              disabled={savingSetting}
              value={me?.settings.theme ?? "system"}
              onChange={(e) => {
                void patchSettings({ theme: e.target.value });
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="system">{ID_TEXT.settings.themeSystem}</option>
              <option value="light">{ID_TEXT.settings.themeLight}</option>
              <option value="dark">{ID_TEXT.settings.themeDark}</option>
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
              {ID_TEXT.settings.periodLabel}
            </span>
            <select
              aria-label={ID_TEXT.settings.periodLabel}
              disabled={savingSetting}
              value={me?.settings.periodMode ?? "calendar"}
              onChange={(e) => {
                void patchSettings({ periodMode: e.target.value });
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="calendar">{ID_TEXT.settings.periodCalendar}</option>
              <option value="payday">{ID_TEXT.settings.periodPayday}</option>
            </select>
          </label>
        </section>

        {/* Shortcuts & Tools */}
        <section
          style={{
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            overflow: "hidden",
          }}
        >
          <Link
            to="/dompet"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              minHeight: "var(--touch-min)",
              padding: "12px 16px",
              color: "var(--text)",
              textDecoration: "none",
              borderBottom: "1px solid var(--border)",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "10px",
                fontSize: "var(--text-sm)",
                fontWeight: 600,
              }}
            >
              <Wallet size={16} strokeWidth={1.75} aria-hidden="true" />
              {ID_TEXT.settings.walletsShortcut}
            </span>
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
          <Link
            to="/anggaran"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              minHeight: "var(--touch-min)",
              padding: "12px 16px",
              color: "var(--text)",
              textDecoration: "none",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "10px",
                fontSize: "var(--text-sm)",
                fontWeight: 600,
              }}
            >
              <Repeat size={16} strokeWidth={1.75} aria-hidden="true" />
              {ID_TEXT.settings.recurringShortcut}
            </span>
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </section>

        {/* Privacy & AI */}
        <section
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "var(--text-md)", fontWeight: 600 }}>
            {ID_TEXT.settings.privacyTitle}
          </h2>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.settings.ocrConsentLabel}
            </span>
            <select
              aria-label={ID_TEXT.settings.ocrConsentLabel}
              disabled={savingSetting}
              value={me?.settings.ocrConsent ?? "unset"}
              onChange={(e) => {
                void patchSettings({ ocrConsent: e.target.value });
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="unset">{ID_TEXT.settings.ocrUnset}</option>
              <option value="granted">{ID_TEXT.settings.ocrGranted}</option>
              <option value="local-only">{ID_TEXT.settings.ocrLocalOnly}</option>
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.settings.aiConsentLabel}
            </span>
            <select
              aria-label={ID_TEXT.settings.aiConsentLabel}
              disabled={savingSetting}
              value={me?.settings.aiConsent ?? "unset"}
              onChange={(e) => {
                void patchSettings({ aiConsent: e.target.value });
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--bg)",
                color: "var(--text)",
              }}
            >
              <option value="unset">{ID_TEXT.settings.aiUnset}</option>
              <option value="granted">{ID_TEXT.settings.aiGranted}</option>
              <option value="declined">{ID_TEXT.settings.aiDeclined}</option>
            </select>
          </label>

          <Button
            variant="secondary"
            disabled={savingSetting}
            icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              void handleClearAiHistory();
            }}
          >
            {ID_TEXT.settings.clearChatButton}
          </Button>
        </section>

        {/* Category Management */}
        <section
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: "var(--text-md)", fontWeight: 600 }}>
              {ID_TEXT.settings.categoriesTitle}
            </h2>
            <p style={{ margin: "2px 0 0", fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
              {ID_TEXT.settings.categoriesHint}
            </p>
          </div>

          {sortedCategories.map((cat) => (
            <div
              key={cat.id}
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                padding: "8px 0",
                borderTop: "1px solid var(--border)",
                opacity: cat.archived ? 0.6 : 1,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: "140px" }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: "12px",
                    height: "12px",
                    borderRadius: "50%",
                    backgroundColor: cat.color,
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>{cat.name}</span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <select
                  aria-label={`Warna ${cat.name}`}
                  value={cat.color}
                  onChange={(e) => {
                    void updateCategoryFields(cat, { color: e.target.value });
                  }}
                  style={{
                    minHeight: "var(--touch-min)",
                    padding: "0 8px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--bg)",
                    color: "var(--text)",
                  }}
                >
                  {Array.from(new Set([cat.color, ...BUDGET_POS_COLORS])).map((hex) => (
                    <option key={hex} value={hex}>
                      {hex}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  aria-label={`${ID_TEXT.settings.moveUp} ${cat.name}`}
                  onClick={() => {
                    void handleMoveCategory(cat, -1);
                  }}
                  style={{
                    minWidth: "var(--touch-min)",
                    minHeight: "var(--touch-min)",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--surface-2)",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  <ArrowUp size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`${ID_TEXT.settings.moveDown} ${cat.name}`}
                  onClick={() => {
                    void handleMoveCategory(cat, 1);
                  }}
                  style={{
                    minWidth: "var(--touch-min)",
                    minHeight: "var(--touch-min)",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--surface-2)",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  <ArrowDown size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void updateCategoryFields(cat, { archived: !cat.archived });
                  }}
                >
                  {cat.archived
                    ? ID_TEXT.settings.restoreCategory
                    : ID_TEXT.settings.archiveCategory}
                </Button>
              </div>
            </div>
          ))}
        </section>

        {/* Data Maintenance, Quota & Tutorial */}
        <section
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
              {ID_TEXT.settings.receiptQuotaLabel}
            </span>
            <span className="tabular-nums" style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
              {ID_TEXT.settings.receiptQuotaValue(
                receipts.length,
                RECEIPT_MAX_PER_USER,
                totalReceiptMb,
              )}
            </span>
          </div>

          <Button
            variant="secondary"
            disabled={savingSetting}
            icon={<RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              void handleServerRebuild();
            }}
          >
            {ID_TEXT.settings.rebuildButton}
          </Button>

          <Button
            variant="secondary"
            onClick={() => {
              onReplayTutorial();
              void navigate("/");
            }}
          >
            {ID_TEXT.settings.replayTutorialButton}
          </Button>

          <Button
            variant="secondary"
            onClick={() => {
              void signOut().then(() => navigate("/masuk", { replace: true }));
            }}
          >
            {ID_TEXT.common.logout}
          </Button>
        </section>

        {/* Danger Zone: Delete Account */}
        <section
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--danger)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: "var(--text-md)",
              fontWeight: 600,
              color: "var(--danger)",
            }}
          >
            {ID_TEXT.settings.dangerTitle}
          </h2>
          <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
            {ID_TEXT.settings.dangerWarning}
          </p>

          {!deleteModalOpen ? (
            <Button
              variant="danger"
              onClick={() => {
                setDeleteModalOpen(true);
              }}
            >
              {ID_TEXT.settings.deleteAccountButton}
            </Button>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {needReauth ? (
                hasPasswordProvider ? (
                  <Input
                    type="password"
                    label={ID_TEXT.settings.deleteReauthPasswordLabel}
                    value={reauthPassword}
                    onChange={(e) => {
                      setReauthPassword(e.target.value);
                    }}
                  />
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void reauthenticateGoogle().then(() => {
                        setNeedReauth(false);
                      });
                    }}
                  >
                    {ID_TEXT.settings.deleteReauthGoogle}
                  </Button>
                )
              ) : null}

              <Input
                label={ID_TEXT.settings.deleteConfirmLabel}
                placeholder="HAPUS"
                value={confirmText}
                onChange={(e) => {
                  setConfirmText(e.target.value);
                }}
              />

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <Button
                  variant="danger"
                  disabled={confirmText.trim() !== "HAPUS" || deleting}
                  onClick={() => {
                    void handleConfirmDeleteAccount();
                  }}
                >
                  {ID_TEXT.settings.deleteSubmitButton}
                </Button>
                <Button
                  variant="secondary"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteModalOpen(false);
                    setConfirmText("");
                    setNeedReauth(false);
                  }}
                >
                  {ID_TEXT.common.cancel}
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
