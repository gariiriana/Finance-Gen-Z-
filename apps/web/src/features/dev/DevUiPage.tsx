import { CATEGORY_PALETTE, DARK_TOKENS, LIGHT_TOKENS } from "@fgzm/shared";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import {
  AppShell,
  BottomSheet,
  BrandLogo,
  Button,
  EmptyState,
  Input,
  MoneyText,
  NumericKeypad,
  ProgressBar,
  Skeleton,
  StatusNotice,
  SyncIndicator,
  Toast,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";

export function DevUiPage() {
  const [searchParams] = useSearchParams();
  const initialTheme = searchParams.get("theme") === "dark" ? "dark" : "light";
  const [theme, setTheme] = useState<"light" | "dark">(initialTheme);
  const [amount, setAmount] = useState<number>(45000);
  const [note, setNote] = useState<string>("");
  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [toastOpen, setToastOpen] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    return () => {
      document.documentElement.removeAttribute("data-theme");
    };
  }, [theme]);

  const tokenList = theme === "dark" ? DARK_TOKENS : LIGHT_TOKENS;

  return (
    <AppShell
      title={ID_TEXT.devUi.pageTitle}
      theme={theme}
      syncStatus="saved"
      onAddClick={() => {
        setSheetOpen(true);
      }}
      headerRight={
        <div style={{ display: "flex", gap: "8px" }}>
          <Button
            variant={theme === "light" ? "primary" : "secondary"}
            onClick={() => {
              setTheme("light");
            }}
          >
            {ID_TEXT.devUi.themeToggleLight}
          </Button>
          <Button
            variant={theme === "dark" ? "primary" : "secondary"}
            onClick={() => {
              setTheme("dark");
            }}
          >
            {ID_TEXT.devUi.themeToggleDark}
          </Button>
        </div>
      }
    >
      <p style={{ margin: "0 0 24px", color: "var(--text-2)" }}>{ID_TEXT.devUi.pageSubtitle}</p>

      <section
        style={{
          paddingBottom: "24px",
          marginBottom: "24px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionBrand}
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "24px" }}>
          <div
            style={{
              padding: "16px",
              backgroundColor: "var(--bg)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius)",
            }}
          >
            <BrandLogo variant="full" size="auth" theme={theme} />
          </div>
          <div
            style={{
              padding: "16px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius)",
              display: "flex",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <BrandLogo variant="monogram" size="header" theme={theme} />
            <span style={{ fontWeight: 600 }}>{ID_TEXT.appName}</span>
          </div>
        </div>
      </section>

      <section
        style={{
          paddingBottom: "24px",
          marginBottom: "24px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionTokens}
        </h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
            gap: "8px",
            marginBottom: "16px",
          }}
        >
          {(
            [
              ["--bg", tokenList.bg],
              ["--surface", tokenList.surface],
              ["--brand", tokenList.brand],
              ["--income", tokenList.income],
              ["--warn", tokenList.warn],
              ["--danger", tokenList.danger],
              ["--partner", tokenList.partner],
              ["--text", tokenList.text],
            ] as const
          ).map(([name, hex]) => (
            <div
              key={name}
              style={{
                padding: "8px",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <span
                style={{
                  width: "20px",
                  height: "20px",
                  borderRadius: "4px",
                  backgroundColor: hex,
                  border: "1px solid var(--border-strong)",
                  flexShrink: 0,
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "var(--text-xs)", fontWeight: 600 }}>{name}</div>
                <div
                  className="tabular-nums"
                  style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}
                >
                  {hex}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
          {CATEGORY_PALETTE.map((cat) => {
            const hex = theme === "dark" ? cat.dark : cat.light;
            return (
              <span
                key={cat.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "var(--text-sm)",
                  color: "var(--text)",
                }}
              >
                <span
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "50%",
                    backgroundColor: hex,
                  }}
                />
                <span>{cat.label}</span>
              </span>
            );
          })}
        </div>
      </section>

      <section
        style={{
          paddingBottom: "24px",
          marginBottom: "24px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionTypography}
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ color: "var(--text-2)", fontSize: "var(--text-sm)" }}>Saldo utama</span>
            <MoneyText amount={12_480_000} size="hero" />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ color: "var(--text-2)", fontSize: "var(--text-sm)" }}>Pemasukan</span>
            <MoneyText amount={5_000_000} kind="income" size="md" />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ color: "var(--text-2)", fontSize: "var(--text-sm)" }}>Pengeluaran</span>
            <MoneyText amount={45_000} kind="expense" size="md" />
          </div>
          <div
            className="tabular-nums"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              paddingTop: "8px",
              borderTop: "1px solid var(--border)",
              fontSize: "var(--text-lg)",
              fontWeight: 600,
            }}
          >
            <span>{ID_TEXT.devUi.tabularSampleA}</span>
            <span>{ID_TEXT.devUi.tabularSampleB}</span>
          </div>
        </div>
      </section>

      <section
        style={{
          paddingBottom: "24px",
          marginBottom: "24px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionButtons}
        </h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "16px" }}>
          <Button variant="primary">{ID_TEXT.common.save}</Button>
          <Button variant="secondary">{ID_TEXT.common.cancel}</Button>
          <Button variant="ghost">{ID_TEXT.common.undo}</Button>
          <Button
            variant="danger"
            icon={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}
          >
            {ID_TEXT.common.deleteSpace}
          </Button>
        </div>
        <div style={{ display: "grid", gap: "12px", maxWidth: "420px" }}>
          <Input
            label={ID_TEXT.devUi.sampleNoteLabel}
            placeholder={ID_TEXT.devUi.sampleNotePlaceholder}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
          <Input
            label={ID_TEXT.devUi.sampleAmountLabel}
            defaultValue="0"
            errorText={ID_TEXT.devUi.sampleErrorText}
          />
        </div>
      </section>

      <section
        style={{
          paddingBottom: "24px",
          marginBottom: "24px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionBudget}
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <ProgressBar label={ID_TEXT.devUi.budgetNormal} allocated={3_500_000} spent={2_520_000} />
          <ProgressBar label={ID_TEXT.devUi.budgetWarn} allocated={2_100_000} spent={2_016_000} />
          <ProgressBar label={ID_TEXT.devUi.budgetOver} allocated={1_000_000} spent={1_120_000} />
          <StatusNotice
            tone="partner"
            message={ID_TEXT.devUi.partnerBanner}
            action={<Button variant="secondary">{ID_TEXT.devUi.partnerAction}</Button>}
          />
          <StatusNotice
            tone="danger"
            message="Penyimpanan foto penuh, transaksi tetap bisa dicatat."
            action={<AlertTriangle size={18} strokeWidth={1.75} aria-hidden="true" />}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: "16px" }}>
            <SyncIndicator status="saving" />
            <SyncIndicator status="saved" />
            <SyncIndicator status="offline" pendingCount={3} />
          </div>
        </div>
      </section>

      <section
        style={{
          paddingBottom: "24px",
          marginBottom: "24px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionKeypad}
        </h2>
        <div style={{ maxWidth: "360px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div
            style={{
              padding: "12px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius)",
              display: "flex",
              justifyContent: "flex-end",
            }}
          >
            <MoneyText amount={amount} size="hero" />
          </div>
          <NumericKeypad value={amount} onChange={setAmount} />
          <Button
            variant="secondary"
            onClick={() => {
              setSheetOpen(true);
            }}
          >
            {ID_TEXT.devUi.openSheet}
          </Button>
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: "var(--text-lg)", fontWeight: 600, margin: "0 0 12px" }}>
          {ID_TEXT.devUi.sectionFeedback}
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                setToastOpen(true);
              }}
            >
              {ID_TEXT.devUi.triggerToast}
            </Button>
          </div>
          <Skeleton rows={3} />
          <EmptyState
            message={ID_TEXT.common.exampleEmptyTitle}
            actionLabel={ID_TEXT.common.exampleEmptyAction}
            onAction={() => {
              setSheetOpen(true);
            }}
          />
        </div>
      </section>

      <BottomSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
        }}
        title={ID_TEXT.devUi.sheetTitle}
      >
        <p style={{ margin: "0 0 12px", color: "var(--text-2)" }}>
          {ID_TEXT.devUi.sheetDescription}
        </p>
        <div style={{ marginBottom: "12px", textAlign: "right" }}>
          <MoneyText amount={amount} size="hero" />
        </div>
        <NumericKeypad value={amount} onChange={setAmount} />
        <div style={{ marginTop: "12px" }}>
          <Button
            variant="primary"
            fullWidth
            onClick={() => {
              setSheetOpen(false);
            }}
          >
            {ID_TEXT.common.save}
          </Button>
        </div>
      </BottomSheet>

      <Toast
        open={toastOpen}
        message={ID_TEXT.devUi.deletedToast}
        actionLabel={ID_TEXT.common.undo}
        onAction={() => {
          setToastOpen(false);
        }}
        onDismiss={() => {
          setToastOpen(false);
        }}
      />
    </AppShell>
  );
}
