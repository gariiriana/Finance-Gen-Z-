import {
  BUDGET_POS_COLORS,
  computeGoalProgress,
  formatRupiah,
  getTodayWibDate,
} from "@fgzm/shared";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  BottomSheet,
  Button,
  EmptyState,
  Input,
  MoneyText,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalGoalRow, LocalWalletRow } from "../../sync/db.js";
import { deleteGoalLocal, upsertGoalLocal } from "../../sync/writer.js";

export interface GoalsTabProps {
  userId: string;
  goals: LocalGoalRow[];
  wallets: LocalWalletRow[];
  onDepositGoal: (goal: LocalGoalRow) => void;
}

function GoalFormBody({
  userId,
  wallets,
  editingGoal,
  onClose,
}: {
  userId: string;
  wallets: LocalWalletRow[];
  editingGoal: LocalGoalRow | null;
  onClose: () => void;
}) {
  const [name, setName] = useState<string>(editingGoal?.name ?? "");
  const [targetRaw, setTargetRaw] = useState<string>(
    editingGoal ? String(editingGoal.targetAmount) : "",
  );
  const [deadline, setDeadline] = useState<string>(editingGoal?.deadline ?? "");
  const [walletId, setWalletId] = useState<string>(editingGoal?.walletId ?? "");
  const [color, setColor] = useState<string>(editingGoal?.color ?? BUDGET_POS_COLORS[3]);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    const trimmed = name.trim();
    const targetAmount = Number.parseInt(targetRaw.replace(/\D+/g, ""), 10);
    if (!trimmed) {
      setError("Nama target wajib diisi.");
      return;
    }
    if (!Number.isSafeInteger(targetAmount) || targetAmount <= 0) {
      setError("Nominal target harus lebih dari Rp0.");
      return;
    }

    setSaving(true);
    try {
      await upsertGoalLocal(userId, {
        ...(editingGoal ? { id: editingGoal.id } : {}),
        name: trimmed,
        targetAmount,
        deadline: deadline.trim() ? deadline.trim() : null,
        walletId: walletId ? walletId : null,
        color,
        archived: editingGoal ? editingGoal.archived === 1 : false,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan target tabungan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(e);
      }}
      style={{ display: "flex", flexDirection: "column", gap: "14px" }}
    >
      {error ? <StatusNotice tone="danger" message={error} /> : null}

      <Input
        label={ID_TEXT.goals.nameLabel}
        placeholder={ID_TEXT.goals.namePlaceholder}
        value={name}
        maxLength={40}
        onChange={(e) => {
          setName(e.target.value);
        }}
      />

      <Input
        label={ID_TEXT.goals.targetAmountLabel}
        inputMode="numeric"
        value={targetRaw}
        onChange={(e) => {
          setTargetRaw(e.target.value.replace(/\D+/g, ""));
        }}
        className="tabular-nums"
        style={{ textAlign: "right" }}
      />

      <Input
        label={ID_TEXT.goals.deadlineLabel}
        type="date"
        value={deadline}
        onChange={(e) => {
          setDeadline(e.target.value);
        }}
      />

      <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
          {ID_TEXT.goals.walletLabel}
        </span>
        <select
          aria-label={ID_TEXT.goals.walletLabel}
          value={walletId}
          onChange={(e) => {
            setWalletId(e.target.value);
          }}
          style={{
            minHeight: "var(--touch-min)",
            padding: "0 10px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            fontSize: "var(--text-base)",
          }}
        >
          <option value="">{ID_TEXT.goals.noWalletOption}</option>
          {wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>

      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        {BUDGET_POS_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`Warna target ${hex}`}
            onClick={() => {
              setColor(hex);
            }}
            style={{
              width: "30px",
              height: "30px",
              borderRadius: "999px",
              border: color === hex ? "2px solid var(--text)" : "1px solid var(--border)",
              backgroundColor: hex,
              cursor: "pointer",
            }}
          />
        ))}
      </div>

      <Button type="submit" variant="primary" disabled={saving}>
        {ID_TEXT.common.save}
      </Button>
    </form>
  );
}

export function GoalsTab({ userId, goals, wallets, onDepositGoal }: GoalsTabProps) {
  const [todayDate] = useState<string>(() => getTodayWibDate());
  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [editingGoal, setEditingGoal] = useState<LocalGoalRow | null>(null);

  const walletMap = new Map(wallets.map((w) => [w.id, w.name]));

  function openNewGoal(): void {
    setEditingGoal(null);
    setSheetOpen(true);
  }

  function openEditGoal(goal: LocalGoalRow): void {
    setEditingGoal(goal);
    setSheetOpen(true);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
          {ID_TEXT.goals.tabLabel}
        </h2>
        <Button
          variant="primary"
          icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={openNewGoal}
        >
          {ID_TEXT.goals.addButton}
        </Button>
      </div>

      {goals.length === 0 ? (
        <EmptyState
          message={ID_TEXT.goals.emptyMessage}
          actionLabel={ID_TEXT.goals.addButton}
          onAction={openNewGoal}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {goals.map((goal) => {
            const progress = computeGoalProgress({
              targetAmount: goal.targetAmount,
              savedAmount: goal.savedAmount,
              deadline: goal.deadline,
              todayDate,
            });
            const linkedWalletName = goal.walletId ? walletMap.get(goal.walletId) : undefined;

            return (
              <div
                key={goal.id}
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
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                    <span style={{ fontSize: "var(--text-base)", fontWeight: 700 }}>
                      {goal.name}
                    </span>
                    <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                      {[
                        linkedWalletName ? `Dompet: ${linkedWalletName}` : null,
                        goal.deadline ? `Tenggat: ${goal.deadline}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Target fleksibel"}
                    </span>
                  </div>
                  <MoneyText amount={goal.targetAmount} size="md" />
                </div>

                {/* Progress bar */}
                <div
                  role="progressbar"
                  aria-label={goal.name}
                  aria-valuenow={progress.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  style={{
                    width: "100%",
                    height: "8px",
                    borderRadius: "var(--radius-sm)",
                    backgroundColor: "var(--surface-2)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${String(progress.percent)}%`,
                      height: "100%",
                      backgroundColor: progress.reached ? "var(--income)" : goal.color,
                      borderRadius: "var(--radius-sm)",
                    }}
                  />
                </div>

                <div
                  className="tabular-nums"
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    gap: "6px",
                    fontSize: "var(--text-xs)",
                    color: progress.reached ? "var(--income)" : "var(--text-2)",
                  }}
                >
                  <span>
                    {ID_TEXT.goals.progressLabel(
                      formatRupiah(Math.max(0, goal.savedAmount)),
                      formatRupiah(goal.targetAmount),
                      progress.percent,
                    )}
                  </span>
                  <span style={{ fontWeight: 600 }}>
                    {progress.reached ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <Check size={14} strokeWidth={2} aria-hidden="true" />
                        {ID_TEXT.goals.reachedLabel}
                      </span>
                    ) : (
                      ID_TEXT.goals.remainingLabel(formatRupiah(progress.remainingAmount))
                    )}
                  </span>
                </div>

                {progress.neededPerMonth !== null ? (
                  <div
                    className="tabular-nums"
                    style={{ fontSize: "var(--text-xs)", color: "var(--text)", fontWeight: 500 }}
                  >
                    {ID_TEXT.goals.perMonthLabel(formatRupiah(progress.neededPerMonth))}
                  </div>
                ) : null}

                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", paddingTop: "4px" }}>
                  <Button
                    variant="primary"
                    onClick={() => {
                      onDepositGoal(goal);
                    }}
                  >
                    {ID_TEXT.goals.depositButton}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<Pencil size={15} strokeWidth={1.75} aria-hidden="true" />}
                    onClick={() => {
                      openEditGoal(goal);
                    }}
                  >
                    Ubah
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />}
                    onClick={() => {
                      void deleteGoalLocal(userId, goal.id);
                    }}
                  >
                    {ID_TEXT.common.deleteSpace}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
        }}
        title={editingGoal ? ID_TEXT.goals.editTitle : ID_TEXT.goals.newTitle}
      >
        {sheetOpen ? (
          <GoalFormBody
            key={editingGoal?.id ?? "new"}
            userId={userId}
            wallets={wallets}
            editingGoal={editingGoal}
            onClose={() => {
              setSheetOpen(false);
            }}
          />
        ) : null}
      </BottomSheet>
    </div>
  );
}
