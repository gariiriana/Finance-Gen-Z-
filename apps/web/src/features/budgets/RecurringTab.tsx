import {
  formatRupiah,
  getTodayWibDate,
  resolveInitialRecurringRunDate,
  type RecurringRule,
  type RecurringTemplate,
} from "@fgzm/shared";
import { Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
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
import type { LocalCategoryRow, LocalRecurringRow, LocalWalletRow } from "../../sync/db.js";
import { deleteRecurringLocal, upsertRecurringLocal } from "../../sync/writer.js";

export interface RecurringTabProps {
  userId: string;
  recurringList: LocalRecurringRow[];
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
}

const WEEKDAYS_ID = [
  { value: 1, label: "Senin" },
  { value: 2, label: "Selasa" },
  { value: 3, label: "Rabu" },
  { value: 4, label: "Kamis" },
  { value: 5, label: "Jumat" },
  { value: 6, label: "Sabtu" },
  { value: 0, label: "Minggu" },
] as const;

function parseTemplate(raw: string): RecurringTemplate | null {
  try {
    return JSON.parse(raw) as RecurringTemplate;
  } catch {
    return null;
  }
}

function parseRule(raw: string): RecurringRule | null {
  try {
    return JSON.parse(raw) as RecurringRule;
  } catch {
    return null;
  }
}

function RecurringFormBody({
  userId,
  wallets,
  categories,
  editingRow,
  onClose,
}: {
  userId: string;
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
  editingRow: LocalRecurringRow | null;
  onClose: () => void;
}) {
  const existingTpl = editingRow ? parseTemplate(editingRow.template) : null;
  const existingRule = editingRow ? parseRule(editingRow.rule) : null;

  const [txType, setTxType] = useState<"expense" | "income" | "transfer">(
    existingTpl?.type ?? "expense",
  );
  const [amountRaw, setAmountRaw] = useState<string>(existingTpl ? String(existingTpl.amount) : "");
  const [walletId, setWalletId] = useState<string>(existingTpl?.walletId ?? wallets[0]?.id ?? "");
  const [toWalletId, setToWalletId] = useState<string>(
    existingTpl?.toWalletId ?? wallets[1]?.id ?? wallets[0]?.id ?? "",
  );
  const [categoryId, setCategoryId] = useState<string>(
    existingTpl?.categoryId ??
      categories.find((c) => c.kind === (existingTpl?.type === "income" ? "income" : "expense"))
        ?.id ??
      "",
  );
  const [note, setNote] = useState<string>(existingTpl?.note ?? "");
  const [frequency, setFrequency] = useState<"monthly" | "weekly">(
    existingRule?.frequency ?? "monthly",
  );
  const [dayOfMonth, setDayOfMonth] = useState<number>(existingRule?.dayOfMonth ?? 25);
  const [weekday, setWeekday] = useState<number>(existingRule?.weekday ?? 1);
  const [startDate, setStartDate] = useState<string>(editingRow?.startDate ?? getTodayWibDate());
  const [endDate, setEndDate] = useState<string>(editingRow?.endDate ?? "");
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const filteredCategories = categories.filter(
    (c) => c.kind === (txType === "income" ? "income" : "expense"),
  );
  const activeCatId = filteredCategories.some((c) => c.id === categoryId)
    ? categoryId
    : (filteredCategories[0]?.id ?? "");

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    const amount = Number.parseInt(amountRaw.replace(/\D+/g, ""), 10);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setError("Nominal harus lebih dari Rp0.");
      return;
    }
    if (!walletId) {
      setError("Pilih dompet dulu.");
      return;
    }
    if (txType === "transfer" && (!toWalletId || toWalletId === walletId)) {
      setError("Dompet tujuan transfer harus berbeda.");
      return;
    }
    if (txType !== "transfer" && !activeCatId) {
      setError("Pilih kategori dulu.");
      return;
    }

    const rule: RecurringRule =
      frequency === "monthly"
        ? { frequency: "monthly", dayOfMonth }
        : { frequency: "weekly", weekday };
    const template: RecurringTemplate = {
      type: txType,
      amount,
      walletId,
      toWalletId: txType === "transfer" ? toWalletId : null,
      categoryId: txType === "transfer" ? null : activeCatId,
      goalId: existingTpl?.goalId ?? null,
      note: note.trim(),
      merchant: existingTpl?.merchant ?? null,
    };

    const nextRunDate = resolveInitialRecurringRunDate(startDate, rule);
    setSaving(true);
    try {
      await upsertRecurringLocal(userId, {
        ...(editingRow ? { id: editingRow.id } : {}),
        template,
        rule,
        startDate,
        endDate: endDate.trim() ? endDate.trim() : null,
        nextRunDate,
        active: editingRow ? editingRow.active === 1 : true,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan jadwal berulang.");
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

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
        {(["expense", "income", "transfer"] as const).map((t) => (
          <Button
            key={t}
            type="button"
            variant={txType === t ? "primary" : "secondary"}
            onClick={() => {
              setTxType(t);
            }}
          >
            {ID_TEXT.tx.types[t]}
          </Button>
        ))}
      </div>

      <Input
        label={ID_TEXT.tx.amountLabel}
        inputMode="numeric"
        value={amountRaw}
        onChange={(e) => {
          setAmountRaw(e.target.value.replace(/\D+/g, ""));
        }}
        className="tabular-nums"
        style={{ textAlign: "right" }}
      />

      {txType !== "transfer" ? (
        <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
            {ID_TEXT.tx.categoryLabel}
          </span>
          <select
            aria-label={ID_TEXT.tx.categoryLabel}
            value={activeCatId}
            onChange={(e) => {
              setCategoryId(e.target.value);
            }}
            style={{
              minHeight: "var(--touch-min)",
              padding: "0 10px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
            }}
          >
            {filteredCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
          {txType === "transfer" ? ID_TEXT.tx.fromWalletLabel : ID_TEXT.tx.walletLabel}
        </span>
        <select
          aria-label={txType === "transfer" ? ID_TEXT.tx.fromWalletLabel : ID_TEXT.tx.walletLabel}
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
          }}
        >
          {wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>

      {txType === "transfer" ? (
        <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
            {ID_TEXT.tx.toWalletLabel}
          </span>
          <select
            aria-label={ID_TEXT.tx.toWalletLabel}
            value={toWalletId}
            onChange={(e) => {
              setToWalletId(e.target.value);
            }}
            style={{
              minHeight: "var(--touch-min)",
              padding: "0 10px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
            }}
          >
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
            {ID_TEXT.recurring.frequencyLabel}
          </span>
          <select
            aria-label={ID_TEXT.recurring.frequencyLabel}
            value={frequency}
            onChange={(e) => {
              setFrequency(e.target.value === "weekly" ? "weekly" : "monthly");
            }}
            style={{
              minHeight: "var(--touch-min)",
              padding: "0 10px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
            }}
          >
            <option value="monthly">{ID_TEXT.recurring.monthly}</option>
            <option value="weekly">{ID_TEXT.recurring.weekly}</option>
          </select>
        </label>

        {frequency === "monthly" ? (
          <Input
            label={ID_TEXT.recurring.dayOfMonthLabel}
            type="number"
            min={1}
            max={31}
            value={String(dayOfMonth)}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              if (Number.isInteger(v)) setDayOfMonth(Math.max(1, Math.min(31, v)));
            }}
          />
        ) : (
          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.recurring.weekdayLabel}
            </span>
            <select
              aria-label={ID_TEXT.recurring.weekdayLabel}
              value={weekday}
              onChange={(e) => {
                setWeekday(Number.parseInt(e.target.value, 10));
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
              }}
            >
              {WEEKDAYS_ID.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {frequency === "monthly" ? (
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
          {ID_TEXT.recurring.dayOfMonthHint}
        </span>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
        <Input
          label={ID_TEXT.recurring.startDateLabel}
          type="date"
          value={startDate}
          onChange={(e) => {
            setStartDate(e.target.value);
          }}
        />
        <Input
          label={ID_TEXT.recurring.endDateLabel}
          type="date"
          value={endDate}
          onChange={(e) => {
            setEndDate(e.target.value);
          }}
        />
      </div>

      <Input
        label={ID_TEXT.tx.noteLabel}
        placeholder="Contoh: Kos bulanan"
        value={note}
        maxLength={240}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />

      <Button type="submit" variant="primary" disabled={saving}>
        {ID_TEXT.common.save}
      </Button>
    </form>
  );
}

export function RecurringTab({ userId, recurringList, wallets, categories }: RecurringTabProps) {
  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [editingRow, setEditingRow] = useState<LocalRecurringRow | null>(null);

  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const walletMap = new Map(wallets.map((w) => [w.id, w.name]));

  async function toggleActive(row: LocalRecurringRow): Promise<void> {
    const tpl = parseTemplate(row.template);
    const rule = parseRule(row.rule);
    if (!tpl || !rule) return;
    await upsertRecurringLocal(userId, {
      id: row.id,
      template: tpl,
      rule,
      startDate: row.startDate,
      endDate: row.endDate,
      nextRunDate: row.nextRunDate,
      active: row.active === 0,
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 700 }}>
          {ID_TEXT.recurring.tabLabel}
        </h2>
        <Button
          variant="primary"
          icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={() => {
            setEditingRow(null);
            setSheetOpen(true);
          }}
        >
          {ID_TEXT.recurring.addButton}
        </Button>
      </div>

      {recurringList.length === 0 ? (
        <EmptyState
          message={ID_TEXT.recurring.emptyMessage}
          actionLabel={ID_TEXT.recurring.addButton}
          onAction={() => {
            setEditingRow(null);
            setSheetOpen(true);
          }}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {recurringList.map((row) => {
            const tpl = parseTemplate(row.template);
            const rule = parseRule(row.rule);
            if (!tpl || !rule) return null;

            const isActive = row.active === 1;
            const labelTitle =
              tpl.note.trim() ||
              (tpl.categoryId
                ? (catMap.get(tpl.categoryId) ?? ID_TEXT.tx.types[tpl.type])
                : ID_TEXT.tx.types[tpl.type]);
            const ruleText =
              rule.frequency === "monthly"
                ? `Tiap tanggal ${String(rule.dayOfMonth ?? 1)}`
                : `Tiap hari ${WEEKDAYS_ID.find((d) => d.value === rule.weekday)?.label ?? "Senin"}`;
            const walletName = walletMap.get(tpl.walletId) ?? "Dompet";

            return (
              <div
                key={row.id}
                style={{
                  padding: "16px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  opacity: isActive ? 1 : 0.72,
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
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontSize: "var(--text-base)", fontWeight: 700 }}>
                        {labelTitle}
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "2px 6px",
                          borderRadius: "var(--radius-sm)",
                          backgroundColor: isActive ? "var(--brand-soft)" : "var(--surface-2)",
                          color: isActive ? "var(--brand)" : "var(--text-2)",
                        }}
                      >
                        {isActive ? ID_TEXT.recurring.activeBadge : ID_TEXT.recurring.pausedBadge}
                      </span>
                    </div>
                    <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                      {ruleText} · {walletName} · {ID_TEXT.recurring.nextRunLabel(row.nextRunDate)}
                    </span>
                  </div>
                  <MoneyText amount={tpl.amount} kind={tpl.type} size="md" />
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  <Button
                    variant="secondary"
                    icon={
                      isActive ? (
                        <Pause size={15} strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Play size={15} strokeWidth={1.75} aria-hidden="true" />
                      )
                    }
                    onClick={() => {
                      void toggleActive(row);
                    }}
                  >
                    {isActive ? ID_TEXT.recurring.pauseButton : ID_TEXT.recurring.resumeButton}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<Pencil size={15} strokeWidth={1.75} aria-hidden="true" />}
                    onClick={() => {
                      setEditingRow(row);
                      setSheetOpen(true);
                    }}
                  >
                    Ubah
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />}
                    onClick={() => {
                      void deleteRecurringLocal(userId, row.id);
                    }}
                  >
                    {ID_TEXT.common.deleteSpace}
                  </Button>
                </div>

                <span
                  className="tabular-nums"
                  style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}
                >
                  Nominal tetap: {formatRupiah(tpl.amount)}
                </span>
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
        title={editingRow ? ID_TEXT.recurring.editTitle : ID_TEXT.recurring.newTitle}
      >
        {sheetOpen ? (
          <RecurringFormBody
            key={editingRow?.id ?? "new"}
            userId={userId}
            wallets={wallets}
            categories={categories}
            editingRow={editingRow}
            onClose={() => {
              setSheetOpen(false);
            }}
          />
        ) : null}
      </BottomSheet>
    </div>
  );
}
