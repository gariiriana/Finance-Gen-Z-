import {
  BUDGET_POS_COLORS,
  BUDGET_STEP_BP,
  BUDGET_TOTAL_BP,
  MAX_BUDGET_POS,
  allocateBudgetAmounts,
  buildTemplate503020,
  computeBudgetRealization,
  computeGoalProgress,
  computeRecapMetrics,
  createUlid,
  formatBpPercent,
  formatRupiah,
  getBudgetPeriodKey,
  getPeriodRange,
  getTodayWibDate,
  listMonthsCoveringRange,
  shiftPeriodAnchor,
  splitRemainingBpEvenly,
  validateBudgetPositions,
  type BudgetBasis,
  type BudgetPosItem,
  type PartnerBudgetResponse,
  type PartnerGoalsResponse,
  type PeriodMode,
  type RecapTxInput,
} from "@fgzm/shared";
import { Check, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  AppShell,
  Button,
  Input,
  MoneyText,
  ProgressBar,
  Skeleton,
  StatusNotice,
} from "../../components/ui/index.js";
import { ContextualTipBanner } from "../tutorial/ContextualTipBanner.js";
import { ID_TEXT } from "../../i18n/id.js";
import { apiFetch } from "../../lib/api.js";
import type {
  LocalBudgetRow,
  LocalCategoryRow,
  LocalGoalRow,
  LocalTransactionRow,
} from "../../sync/db.js";
import { ensureMonthsLoaded, useSyncStore } from "../../sync/engine.js";
import {
  useLocalBudgets,
  useLocalCategories,
  useLocalGoals,
  useLocalRecurring,
  useLocalTransactions,
  useLocalWallets,
} from "../../sync/useSyncData.js";
import { upsertBudgetLocal } from "../../sync/writer.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePartner } from "../partner/PartnerContext.js";
import { PartnerSwitcher } from "../partner/PartnerSwitcher.js";
import { GoalsTab } from "./GoalsTab.js";
import { RecurringTab } from "./RecurringTab.js";
import { parseBudgetPositions } from "./budgetThreshold.js";

export interface BudgetsPageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
  onDepositGoal?: (goal: LocalGoalRow) => void;
}

function toRecapInput(row: LocalTransactionRow): RecapTxInput {
  return {
    id: row.id,
    type: row.type,
    amount: row.amount,
    walletId: row.walletId,
    toWalletId: row.toWalletId,
    categoryId: row.categoryId,
    note: row.note,
    merchant: row.merchant,
    occurredAt: row.occurredAt,
    localDate: row.localDate,
    receiptIds: [],
    deleted: row.deleted,
  };
}

function BudgetPeriodEditor({
  userId,
  periodKey,
  prevPeriodKey,
  prevPeriodLabel,
  periodIncome,
  savedBudget,
  prevSavedBudget,
  expenseCategories,
  goals,
  periodTransactions,
  rangeStartDate,
  rangeEndDate,
  feedback,
  onFeedback,
}: {
  userId: string;
  periodKey: string;
  prevPeriodKey: string;
  prevPeriodLabel: string;
  periodIncome: number;
  savedBudget: LocalBudgetRow | undefined;
  prevSavedBudget: LocalBudgetRow | undefined;
  expenseCategories: LocalCategoryRow[];
  goals: LocalGoalRow[];
  periodTransactions: LocalTransactionRow[];
  rangeStartDate: string;
  rangeEndDate: string;
  feedback: { tone: "neutral" | "danger"; message: string } | null;
  onFeedback: (next: { tone: "neutral" | "danger"; message: string } | null) => void;
}) {
  const [totalAmountRaw, setTotalAmountRaw] = useState<string>(() =>
    savedBudget
      ? String(savedBudget.totalAmount)
      : String(periodIncome > 0 ? periodIncome : 7_000_000),
  );
  const [basis, setBasis] = useState<BudgetBasis>(() =>
    savedBudget?.basis === "income" ? "income" : "manual",
  );
  const [positions, setPositions] = useState<BudgetPosItem[]>(() => {
    if (savedBudget) {
      const parsed = parseBudgetPositions(savedBudget.pos);
      if (parsed.length > 0) return parsed;
    }
    return buildTemplate503020(expenseCategories);
  });
  const [copiedFrom, setCopiedFrom] = useState<string | null>(
    () => savedBudget?.copiedFrom ?? null,
  );
  const [saving, setSaving] = useState<boolean>(false);
  const setFeedback = onFeedback;

  const parsedTotalAmount = useMemo(() => {
    const digits = totalAmountRaw.replace(/\D+/g, "");
    if (!digits) return 0;
    const val = Number.parseInt(digits, 10);
    return Number.isSafeInteger(val) && val >= 0 ? val : 0;
  }, [totalAmountRaw]);

  const effectiveTotalAmount = basis === "income" ? periodIncome : parsedTotalAmount;

  const validation = useMemo(() => validateBudgetPositions(positions), [positions]);

  const allocated = useMemo(
    () => allocateBudgetAmounts(effectiveTotalAmount, positions),
    [effectiveTotalAmount, positions],
  );

  const realization = useMemo(
    () =>
      computeBudgetRealization({
        totalAmount: effectiveTotalAmount,
        positions,
        transactions: periodTransactions,
        startDate: rangeStartDate,
        endDate: rangeEndDate,
        expenseCategories,
      }),
    [
      effectiveTotalAmount,
      positions,
      periodTransactions,
      rangeStartDate,
      rangeEndDate,
      expenseCategories,
    ],
  );

  const categoryOwnerMap = useMemo(() => {
    const map = new Map<string, { posId: string; posName: string }>();
    for (const pos of positions) {
      for (const catId of pos.categoryIds) {
        map.set(catId, { posId: pos.id, posName: pos.name });
      }
    }
    return map;
  }, [positions]);

  function handleTotalChange(val: string): void {
    setBasis("manual");
    setTotalAmountRaw(val.replace(/\D+/g, ""));
    setFeedback(null);
  }

  function handleUsePeriodIncome(): void {
    setBasis("income");
    setTotalAmountRaw(String(periodIncome));
    setFeedback(null);
  }

  function applyTemplate503020(): void {
    setPositions(buildTemplate503020(expenseCategories));
    setCopiedFrom(null);
    setFeedback(null);
  }

  function applyTemplateCopyPrev(): void {
    if (!prevSavedBudget) {
      setFeedback({ tone: "neutral", message: ID_TEXT.budgets.noPrevBudget });
      return;
    }
    const prevPositions = parseBudgetPositions(prevSavedBudget.pos);
    if (prevPositions.length === 0) {
      setFeedback({ tone: "neutral", message: ID_TEXT.budgets.noPrevBudget });
      return;
    }
    setPositions(prevPositions.map((p) => ({ ...p, categoryIds: [...p.categoryIds] })));
    setBasis(prevSavedBudget.basis === "income" ? "income" : "manual");
    setTotalAmountRaw(String(prevSavedBudget.totalAmount));
    setCopiedFrom(prevPeriodKey);
    setFeedback({ tone: "neutral", message: ID_TEXT.budgets.copiedPrevSuccess(prevPeriodLabel) });
  }

  function applyTemplateBlank(): void {
    setPositions([
      {
        id: `pos-${createUlid()}`,
        name: "Pos utama",
        bp: BUDGET_TOTAL_BP,
        color: BUDGET_POS_COLORS[0],
        categoryIds: [],
        goalId: null,
      },
    ]);
    setCopiedFrom(null);
    setFeedback(null);
  }

  function handleAddPos(): void {
    if (positions.length >= MAX_BUDGET_POS) {
      setFeedback({ tone: "neutral", message: ID_TEXT.budgets.maxPosNotice });
      return;
    }
    const nextIdx = positions.length;
    setPositions((prev) => [
      ...prev,
      {
        id: `pos-${createUlid()}`,
        name: `Pos ${String(nextIdx + 1)}`,
        bp: 0,
        color: BUDGET_POS_COLORS[nextIdx % BUDGET_POS_COLORS.length] ?? "#15803d",
        categoryIds: [],
        goalId: null,
      },
    ]);
    setFeedback(null);
  }

  function handleRemovePos(posId: string): void {
    if (positions.length <= 1) return;
    setPositions((prev) => prev.filter((p) => p.id !== posId));
    setFeedback(null);
  }

  function handleUpdatePosName(posId: string, name: string): void {
    setPositions((prev) => prev.map((p) => (p.id === posId ? { ...p, name } : p)));
    setFeedback(null);
  }

  function handleUpdatePosColor(posId: string, color: string): void {
    setPositions((prev) => prev.map((p) => (p.id === posId ? { ...p, color } : p)));
  }

  function handleUpdatePosPercent(posId: string, percentValue: number): void {
    const clampedPct = Math.max(0, Math.min(100, percentValue));
    const snappedBp = Math.round((clampedPct * 100) / BUDGET_STEP_BP) * BUDGET_STEP_BP;
    setPositions((prev) => prev.map((p) => (p.id === posId ? { ...p, bp: snappedBp } : p)));
    setFeedback(null);
  }

  function handleToggleCategory(posId: string, catId: string): void {
    setPositions((prev) =>
      prev.map((p) => {
        if (p.id !== posId) return p;
        const exists = p.categoryIds.includes(catId);
        return {
          ...p,
          categoryIds: exists
            ? p.categoryIds.filter((id) => id !== catId)
            : [...p.categoryIds, catId],
        };
      }),
    );
    setFeedback(null);
  }

  function handleSplitRemaining(): void {
    setPositions((prev) => splitRemainingBpEvenly(prev));
    setFeedback(null);
  }

  function handleUpdatePosGoal(posId: string, goalId: string): void {
    setPositions((prev) =>
      prev.map((p) => (p.id === posId ? { ...p, goalId: goalId ? goalId : null } : p)),
    );
    setFeedback(null);
  }

  async function handleSave(): Promise<void> {
    if (!validation.ok) return;
    setSaving(true);
    setFeedback(null);
    try {
      await upsertBudgetLocal(userId, {
        period: periodKey,
        totalAmount: effectiveTotalAmount,
        basis,
        pos: positions.map((p) => ({
          id: p.id,
          name: p.name.trim() || "Pos",
          bp: p.bp,
          color: p.color,
          categoryIds: p.categoryIds,
          goalId: p.goalId ?? null,
        })),
        copiedFrom,
      });
      setFeedback({ tone: "neutral", message: ID_TEXT.budgets.savedBudgetToast });
    } catch (err) {
      setFeedback({
        tone: "danger",
        message: err instanceof Error ? err.message : "Gagal menyimpan pembagian dana.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Total dana card (PRD §10.5) */}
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
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
            {ID_TEXT.budgets.totalBudgetLabel}
          </span>
          <span
            style={{
              fontSize: "var(--text-xs)",
              padding: "4px 8px",
              borderRadius: "var(--radius-sm)",
              backgroundColor: "var(--surface-2)",
              color: "var(--text-2)",
            }}
          >
            {basis === "income"
              ? ID_TEXT.budgets.basisIncomeBadge
              : ID_TEXT.budgets.basisManualBadge}
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr) auto",
            gap: "12px",
            alignItems: "end",
          }}
        >
          <Input
            label="Nominal total dana (Rp)"
            inputMode="numeric"
            value={basis === "income" ? String(periodIncome) : totalAmountRaw}
            onChange={(e) => {
              handleTotalChange(e.target.value);
            }}
            style={{ textAlign: "right" }}
            className="tabular-nums"
          />
          <MoneyText amount={effectiveTotalAmount} size="lg" />
        </div>

        <Button variant="secondary" onClick={handleUsePeriodIncome}>
          {ID_TEXT.budgets.usePeriodIncome(formatRupiah(periodIncome))}
        </Button>

        {/* Template selector */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
            paddingTop: "8px",
            borderTop: "1px solid var(--border)",
          }}
        >
          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)", fontWeight: 500 }}>
            {ID_TEXT.budgets.templatesLabel}
          </span>
          <Button variant="secondary" onClick={applyTemplate503020}>
            {ID_TEXT.budgets.template503020}
          </Button>
          <Button variant="secondary" onClick={applyTemplateCopyPrev}>
            {ID_TEXT.budgets.templateCopyPrev}
          </Button>
          <Button variant="secondary" onClick={applyTemplateBlank}>
            {ID_TEXT.budgets.templateBlank}
          </Button>
        </div>
      </section>

      {feedback ? <StatusNotice tone={feedback.tone} message={feedback.message} /> : null}

      {/* Pos list */}
      <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {positions.map((pos, idx) => {
          const allocRow = allocated[idx];
          const realRow = realization.positions[idx];
          const allocatedRp = allocRow?.allocatedAmount ?? 0;
          const percentDisplay = pos.bp / 100;

          return (
            <div
              key={pos.id}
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
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) auto auto",
                  gap: "10px",
                  alignItems: "end",
                }}
              >
                <Input
                  label={`${ID_TEXT.budgets.posNameLabel} ${String(idx + 1)}`}
                  value={pos.name}
                  maxLength={40}
                  onChange={(e) => {
                    handleUpdatePosName(pos.id, e.target.value);
                  }}
                />
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>Jatah</div>
                  <MoneyText amount={allocatedRp} size="md" />
                </div>
                <Button
                  variant="ghost"
                  aria-label={`Hapus pos ${pos.name}`}
                  disabled={positions.length <= 1}
                  icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => {
                    handleRemovePos(pos.id);
                  }}
                >
                  {ID_TEXT.common.deleteSpace}
                </Button>
              </div>

              {/* Percent slider + 0.5% numeric input */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) 92px",
                  gap: "12px",
                  alignItems: "center",
                }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                    {pos.name || `Pos ${String(idx + 1)}`} · {formatBpPercent(pos.bp)}
                  </span>
                  <input
                    type="range"
                    aria-label={`Persen ${pos.name || `Pos ${String(idx + 1)}`}`}
                    min={0}
                    max={100}
                    step={0.5}
                    value={percentDisplay}
                    onChange={(e) => {
                      handleUpdatePosPercent(pos.id, Number(e.target.value));
                    }}
                    style={{ width: "100%", accentColor: pos.color, minHeight: "var(--touch-min)" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>%</span>
                  <input
                    type="number"
                    aria-label={`Angka persen ${pos.name || `Pos ${String(idx + 1)}`}`}
                    min={0}
                    max={100}
                    step={0.5}
                    value={percentDisplay}
                    onChange={(e) => {
                      handleUpdatePosPercent(pos.id, Number(e.target.value));
                    }}
                    className="tabular-nums"
                    style={{
                      minHeight: "var(--touch-min)",
                      padding: "0 8px",
                      borderRadius: "var(--radius)",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--bg)",
                      color: "var(--text)",
                      textAlign: "right",
                      fontSize: "var(--text-sm)",
                      fontWeight: 600,
                    }}
                  />
                </label>
              </div>

              {/* Color swatches */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                {BUDGET_POS_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Warna pos ${hex}`}
                    onClick={() => {
                      handleUpdatePosColor(pos.id, hex);
                    }}
                    style={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "999px",
                      border:
                        pos.color === hex ? "2px solid var(--text)" : "1px solid var(--border)",
                      backgroundColor: hex,
                      cursor: "pointer",
                    }}
                  />
                ))}
              </div>

              {/* Category assignment (strict 1-category-to-1-pos) */}
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  {ID_TEXT.budgets.posCategoriesLabel}
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {expenseCategories.map((cat) => {
                    const selected = pos.categoryIds.includes(cat.id);
                    const owner = categoryOwnerMap.get(cat.id);
                    const usedByOther = owner !== undefined && owner.posId !== pos.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        disabled={usedByOther}
                        onClick={() => {
                          handleToggleCategory(pos.id, cat.id);
                        }}
                        title={
                          usedByOther
                            ? ID_TEXT.budgets.categoryUsedElsewhere(owner.posName)
                            : cat.name
                        }
                        style={{
                          minHeight: "36px",
                          padding: "0 10px",
                          borderRadius: "var(--radius)",
                          border: selected ? "1.5px solid var(--brand)" : "1px solid var(--border)",
                          backgroundColor: selected ? "var(--brand-soft)" : "var(--bg)",
                          color: usedByOther ? "var(--text-2)" : "var(--text)",
                          opacity: usedByOther ? 0.5 : 1,
                          fontSize: "var(--text-xs)",
                          fontWeight: selected ? 600 : 500,
                          cursor: usedByOther ? "not-allowed" : "pointer",
                        }}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {goals.length > 0 ? (
                <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                    {ID_TEXT.tx.goalLabel}
                  </span>
                  <select
                    aria-label={`${ID_TEXT.tx.goalLabel} ${pos.name}`}
                    value={pos.goalId ?? ""}
                    onChange={(e) => {
                      handleUpdatePosGoal(pos.id, e.target.value);
                    }}
                    style={{
                      minHeight: "var(--touch-min)",
                      padding: "0 10px",
                      borderRadius: "var(--radius)",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--bg)",
                      color: "var(--text)",
                      fontSize: "var(--text-sm)",
                    }}
                  >
                    <option value="">{ID_TEXT.tx.noGoalOption}</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {/* Realization meter */}
              {realRow ? (
                <div
                  style={{
                    paddingTop: "10px",
                    borderTop: "1px solid var(--border)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  <ProgressBar
                    label={pos.name || `Pos ${String(idx + 1)}`}
                    allocated={realRow.allocatedAmount}
                    spent={realRow.spentAmount}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "var(--text-xs)",
                      color:
                        realRow.status === "danger"
                          ? "var(--danger)"
                          : realRow.status === "warn"
                            ? "var(--warn)"
                            : "var(--text-2)",
                    }}
                  >
                    <span className="tabular-nums">
                      {ID_TEXT.budgets.spentOfLabel(
                        formatRupiah(realRow.spentAmount),
                        formatRupiah(realRow.allocatedAmount),
                        realRow.percent,
                      )}
                    </span>
                    <span className="tabular-nums">
                      {realRow.remainingAmount >= 0
                        ? ID_TEXT.budgets.remainingLabel(formatRupiah(realRow.remainingAmount))
                        : ID_TEXT.budgets.overByLabel(
                            formatRupiah(Math.abs(realRow.remainingAmount)),
                          )}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* Actions & Allocation Check (PRD §10.5) */}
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
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {positions.length < MAX_BUDGET_POS ? (
            <Button
              variant="secondary"
              icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={handleAddPos}
            >
              {ID_TEXT.budgets.addPosButton}
            </Button>
          ) : null}

          {validation.totalBp !== BUDGET_TOTAL_BP ? (
            <Button variant="secondary" onClick={handleSplitRemaining}>
              {ID_TEXT.budgets.splitRemainingButton}
            </Button>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "var(--text-sm)",
            fontWeight: 600,
            color: validation.ok ? "var(--income)" : "var(--danger)",
          }}
        >
          {validation.ok ? <Check size={16} strokeWidth={2} aria-hidden="true" /> : null}
          <span>
            {validation.ok
              ? ID_TEXT.budgets.allocatedOk
              : (validation.reason ??
                ID_TEXT.budgets.allocatedMismatch(formatBpPercent(validation.totalBp)))}
          </span>
        </div>

        <Button
          variant="primary"
          disabled={!validation.ok || saving}
          onClick={() => {
            void handleSave();
          }}
        >
          {ID_TEXT.budgets.saveBudgetButton}
        </Button>
      </section>

      {/* Tanpa pos */}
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 600 }}>
            {ID_TEXT.budgets.unallocatedTitle}
          </h2>
          <MoneyText amount={realization.unallocatedSpent} kind="expense" size="sm" />
        </div>

        {realization.unallocatedCategories.length === 0 ? (
          <span style={{ fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
            {ID_TEXT.budgets.unallocatedEmpty}
          </span>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {realization.unallocatedCategories.map((item) => (
              <div
                key={item.categoryId ?? "__none__"}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: "var(--text-sm)",
                  padding: "6px 0",
                  borderTop: "1px solid var(--border)",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: "8px",
                      height: "8px",
                      borderRadius: "999px",
                      backgroundColor: item.color,
                    }}
                  />
                  <span>{item.categoryName}</span>
                </span>
                <MoneyText amount={item.spentAmount} kind="expense" size="sm" />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function BudgetsPage({ theme, onOpenAdd, onLongPressAdd, onDepositGoal }: BudgetsPageProps) {
  const { me, getIdToken, refreshMe } = useAuth();
  const { state: partnerState, mode: viewMode, fetchBudget, fetchGoals } = usePartner();
  const userId = me?.id;
  const isPartnerView = viewMode === "partner" && Boolean(partnerState?.partner);
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  const [activeTab, setActiveTab] = useState<"budget" | "goals" | "recurring">("budget");
  const [anchorDate, setAnchorDate] = useState<string>(() => getTodayWibDate());
  const [paydayDraft, setPaydayDraft] = useState<string>(() => String(me?.payday ?? 25));
  const [updatingMode, setUpdatingMode] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ tone: "neutral" | "danger"; message: string } | null>(
    null,
  );

  const [partnerBudgetState, setPartnerBudgetState] = useState<PartnerBudgetResponse | null>(null);
  const [partnerGoalsState, setPartnerGoalsState] = useState<PartnerGoalsResponse | null>(null);
  const [partnerError, setPartnerError] = useState<string | null>(null);

  const payday = me?.payday ?? null;
  const activeMode: PeriodMode =
    me?.settings.periodMode === "payday" && payday ? "payday" : "calendar";

  const { wallets } = useLocalWallets(userId, false);
  const { categories, loading: categoriesLoading } = useLocalCategories(userId);
  const { transactions } = useLocalTransactions(userId);
  const { budgets, loading: budgetsLoading } = useLocalBudgets(userId);
  const { goals } = useLocalGoals(userId, false);
  const { recurringList } = useLocalRecurring(userId);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === "expense"),
    [categories],
  );

  const range = useMemo(
    () => getPeriodRange(anchorDate, "monthly", activeMode, payday),
    [anchorDate, activeMode, payday],
  );
  const prevAnchor = useMemo(
    () => shiftPeriodAnchor(range, "monthly", activeMode, payday, -1),
    [range, activeMode, payday],
  );
  const prevRange = useMemo(
    () => getPeriodRange(prevAnchor, "monthly", activeMode, payday),
    [prevAnchor, activeMode, payday],
  );

  const periodKey = getBudgetPeriodKey(activeMode, range.startDate);
  const prevPeriodKey = getBudgetPeriodKey(activeMode, prevRange.startDate);

  // Ensure all months intersecting current period are hydrated locally
  const monthsNeeded = useMemo(
    () => listMonthsCoveringRange(range.startDate, range.endDate),
    [range.startDate, range.endDate],
  );
  useEffect(() => {
    if (!userId || isPartnerView || monthsNeeded.length === 0) return;
    void ensureMonthsLoaded(userId, monthsNeeded, getIdToken);
  }, [userId, isPartnerView, getIdToken, monthsNeeded]);

  useEffect(() => {
    if (!isPartnerView) return;
    let cancelled = false;
    const partnerPeriodParam = anchorDate.slice(0, 7);
    void Promise.all([fetchBudget(partnerPeriodParam), fetchGoals()])
      .then(([bRes, gRes]) => {
        if (cancelled) return;
        setPartnerError(null);
        setPartnerBudgetState(bRes);
        setPartnerGoalsState(gRes);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPartnerError(
          err instanceof Error && err.message === "OFFLINE"
            ? ID_TEXT.partner.offlineNotice
            : err instanceof Error
              ? err.message
              : ID_TEXT.apiError,
        );
      });
    return () => {
      cancelled = true;
    };
  }, [isPartnerView, anchorDate, fetchBudget, fetchGoals]);

  const partnerBudget = isPartnerView ? partnerBudgetState : null;
  const partnerGoals = isPartnerView ? partnerGoalsState : null;
  const partnerLoading = isPartnerView && partnerBudget === null && partnerError === null;

  const recapInputs = useMemo(() => transactions.map(toRecapInput), [transactions]);
  const periodMetrics = useMemo(
    () => computeRecapMetrics(recapInputs, [], range),
    [recapInputs, range],
  );

  const savedBudget = budgets.find((b) => b.period === periodKey && b.deleted === 0);
  const prevSavedBudget = budgets.find((b) => b.period === prevPeriodKey && b.deleted === 0);

  async function switchMode(nextMode: PeriodMode): Promise<void> {
    if (updatingMode) return;
    setUpdatingMode(true);
    try {
      await apiFetch("/api/me", getIdToken, {
        method: "PATCH",
        body: JSON.stringify({
          settings: { periodMode: nextMode },
        }),
      });
      await refreshMe();
    } finally {
      setUpdatingMode(false);
    }
  }

  async function savePaydayAndEnable(): Promise<void> {
    const parsedDay = Number.parseInt(paydayDraft, 10);
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 31) return;
    setUpdatingMode(true);
    try {
      await apiFetch("/api/me", getIdToken, {
        method: "PATCH",
        body: JSON.stringify({
          payday: parsedDay,
          settings: { periodMode: "payday" },
        }),
      });
      await refreshMe();
    } finally {
      setUpdatingMode(false);
    }
  }

  const visibleTab = isPartnerView && activeTab === "recurring" ? "budget" : activeTab;

  return (
    <AppShell
      title={
        isPartnerView && partnerState?.partner
          ? `${ID_TEXT.budgets.pageTitle} · ${partnerState.partner.displayName}`
          : ID_TEXT.budgets.pageTitle
      }
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      {...(!isPartnerView
        ? {
            onAddClick: onOpenAdd,
            ...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {}),
          }
        : {})}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        <PartnerSwitcher />
        {!isPartnerView && userId ? (
          <ContextualTipBanner userId={userId} section="budgets" />
        ) : null}

        <div
          role="tablist"
          aria-label="Menu perencanaan anggaran"
          style={{
            display: "grid",
            gridTemplateColumns: isPartnerView
              ? "repeat(2, minmax(0, 1fr))"
              : "repeat(3, minmax(0, 1fr))",
            gap: "6px",
            padding: "4px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          {(isPartnerView
            ? ([
                { id: "budget", label: ID_TEXT.budgets.pageTitle },
                { id: "goals", label: ID_TEXT.goals.tabLabel },
              ] as const)
            : ([
                { id: "budget", label: ID_TEXT.budgets.pageTitle },
                { id: "goals", label: ID_TEXT.goals.tabLabel },
                { id: "recurring", label: ID_TEXT.recurring.tabLabel },
              ] as const)
          ).map((tab) => {
            const selected = visibleTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setActiveTab(tab.id);
                }}
                style={{
                  minHeight: "var(--touch-min)",
                  padding: "0 8px",
                  borderRadius: "var(--radius-sm)",
                  border: 0,
                  backgroundColor: selected ? "var(--brand)" : "transparent",
                  color: selected ? "var(--on-brand)" : "var(--text)",
                  fontSize: "var(--text-sm)",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {isPartnerView ? (
          partnerError ? (
            <StatusNotice tone="danger" message={partnerError} />
          ) : partnerLoading ? (
            <Skeleton rows={4} />
          ) : visibleTab === "goals" ? (
            <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {!partnerGoals || partnerGoals.goals.filter((g) => g.archived === 0).length === 0 ? (
                <StatusNotice tone="neutral" message={ID_TEXT.partner.emptyPartnerGoals} />
              ) : (
                partnerGoals.goals
                  .filter((g) => g.archived === 0)
                  .map((g) => {
                    const progress = computeGoalProgress({
                      targetAmount: g.targetAmount,
                      savedAmount: g.savedAmount,
                      deadline: g.deadline,
                      todayDate: getTodayWibDate(),
                    });
                    return (
                      <div
                        key={g.id}
                        style={{
                          padding: "16px",
                          borderRadius: "var(--radius)",
                          border: "1px solid var(--border)",
                          backgroundColor: "var(--surface)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "8px",
                        }}
                      >
                        <ProgressBar
                          label={g.name}
                          allocated={g.targetAmount}
                          spent={g.savedAmount}
                        />
                        <div
                          className="tabular-nums"
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "var(--text-xs)",
                            color: "var(--text-2)",
                          }}
                        >
                          <span>
                            {formatRupiah(g.savedAmount)} / {formatRupiah(g.targetAmount)} (
                            {String(progress.percent)}%)
                          </span>
                          <span>
                            {progress.reached
                              ? ID_TEXT.goals.reachedLabel
                              : progress.neededPerMonth !== null
                                ? ID_TEXT.goals.perMonthLabel(formatRupiah(progress.neededPerMonth))
                                : ID_TEXT.goals.remainingLabel(
                                    formatRupiah(progress.remainingAmount),
                                  )}
                          </span>
                        </div>
                      </div>
                    );
                  })
              )}
            </section>
          ) : (
            <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div
                style={{
                  padding: "14px 16px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <Button
                  variant="secondary"
                  aria-label="Periode sebelumnya"
                  icon={<ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => {
                    setAnchorDate(shiftPeriodAnchor(range, "monthly", "calendar", null, -1));
                  }}
                >
                  Prev
                </Button>
                <strong style={{ fontSize: "var(--text-sm)", textAlign: "center" }}>
                  {partnerBudget?.periodRange.label ?? range.label}
                </strong>
                <Button
                  variant="secondary"
                  aria-label="Periode berikutnya"
                  icon={<ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => {
                    setAnchorDate(shiftPeriodAnchor(range, "monthly", "calendar", null, 1));
                  }}
                >
                  Next
                </Button>
              </div>

              {partnerBudget && partnerBudget.hiddenWalletsCount > 0 ? (
                <StatusNotice
                  tone="partner"
                  message={`Realisasi tidak menyertakan ${String(partnerBudget.hiddenWalletsCount)} dompet tersembunyi.`}
                />
              ) : null}

              {!partnerBudget || partnerBudget.positions.length === 0 ? (
                <StatusNotice tone="neutral" message={ID_TEXT.partner.emptyPartnerBudget} />
              ) : (
                <div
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
                  {partnerBudget.positions.map((pos) => (
                    <div
                      key={pos.id}
                      style={{ display: "flex", flexDirection: "column", gap: "4px" }}
                    >
                      <ProgressBar label={pos.name} allocated={pos.amount} spent={pos.spent} />
                      <div
                        className="tabular-nums"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "var(--text-xs)",
                          color:
                            pos.status === "danger"
                              ? "var(--danger)"
                              : pos.status === "warn"
                                ? "var(--warn)"
                                : "var(--text-2)",
                        }}
                      >
                        <span>
                          {formatRupiah(pos.spent)} / {formatRupiah(pos.amount)}
                        </span>
                        <span>
                          {pos.remaining >= 0
                            ? ID_TEXT.budgets.remainingLabel(formatRupiah(pos.remaining))
                            : ID_TEXT.budgets.overByLabel(formatRupiah(Math.abs(pos.remaining)))}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )
        ) : visibleTab === "goals" && userId ? (
          <GoalsTab
            userId={userId}
            goals={goals}
            wallets={wallets}
            onDepositGoal={(goal) => {
              if (onDepositGoal) {
                onDepositGoal(goal);
              } else {
                onOpenAdd();
              }
            }}
          />
        ) : activeTab === "recurring" && userId ? (
          <RecurringTab
            userId={userId}
            recurringList={recurringList}
            wallets={wallets}
            categories={categories}
          />
        ) : (
          <>
            {/* Period Header + Navigator + Calendar/Payday mode switcher */}
            <section
              style={{
                padding: "14px 16px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                display: "flex",
                flexDirection: "column",
                gap: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <Button
                  variant="secondary"
                  aria-label="Periode sebelumnya"
                  icon={<ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => {
                    setFeedback(null);
                    setAnchorDate(shiftPeriodAnchor(range, "monthly", activeMode, payday, -1));
                  }}
                >
                  Prev
                </Button>

                <h1
                  style={{
                    margin: 0,
                    fontSize: "var(--text-base)",
                    fontWeight: 700,
                    textAlign: "center",
                  }}
                >
                  {ID_TEXT.budgets.headingPrefix} · {range.label}
                </h1>

                <Button
                  variant="secondary"
                  aria-label="Periode berikutnya"
                  icon={<ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => {
                    setFeedback(null);
                    setAnchorDate(shiftPeriodAnchor(range, "monthly", activeMode, payday, 1));
                  }}
                >
                  Next
                </Button>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
                <Button
                  variant={activeMode === "calendar" ? "primary" : "secondary"}
                  disabled={updatingMode}
                  onClick={() => {
                    void switchMode("calendar");
                  }}
                >
                  {ID_TEXT.budgets.calendarMode}
                </Button>

                {payday ? (
                  <Button
                    variant={activeMode === "payday" ? "primary" : "secondary"}
                    disabled={updatingMode}
                    onClick={() => {
                      void switchMode("payday");
                    }}
                  >
                    {ID_TEXT.budgets.paydayMode(payday)}
                  </Button>
                ) : (
                  <div
                    style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}
                  >
                    <input
                      type="number"
                      aria-label={ID_TEXT.budgets.setPaydayLabel}
                      min={1}
                      max={31}
                      value={paydayDraft}
                      onChange={(e) => {
                        setPaydayDraft(e.target.value);
                      }}
                      style={{
                        width: "72px",
                        minHeight: "var(--touch-min)",
                        padding: "0 8px",
                        borderRadius: "var(--radius)",
                        border: "1px solid var(--border)",
                        backgroundColor: "var(--bg)",
                        color: "var(--text)",
                        textAlign: "center",
                      }}
                    />
                    <Button
                      variant="secondary"
                      disabled={updatingMode}
                      onClick={() => {
                        void savePaydayAndEnable();
                      }}
                    >
                      {ID_TEXT.budgets.savePaydayButton}
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {!userId || categoriesLoading || budgetsLoading ? (
              <Skeleton rows={4} />
            ) : (
              <BudgetPeriodEditor
                key={`${periodKey}:${savedBudget ? String(savedBudget.updatedAt) : "none"}:${String(expenseCategories.length)}`}
                userId={userId}
                periodKey={periodKey}
                prevPeriodKey={prevPeriodKey}
                prevPeriodLabel={prevRange.label}
                periodIncome={periodMetrics.income}
                savedBudget={savedBudget}
                prevSavedBudget={prevSavedBudget}
                expenseCategories={expenseCategories}
                goals={goals}
                periodTransactions={transactions}
                rangeStartDate={range.startDate}
                rangeEndDate={range.endDate}
                feedback={feedback}
                onFeedback={setFeedback}
              />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
