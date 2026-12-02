import { Paperclip, Wallet } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useSearchParams } from "react-router";
import { AppShell, Skeleton, StatusNotice, Toast } from "./components/ui/index.js";
import { AuthActionPage } from "./features/auth/AuthActionPage.js";
import { AuthLayout } from "./features/auth/AuthLayout.js";
import { AuthProvider, useAuth } from "./features/auth/AuthProvider.js";
import { ForgotPasswordPage } from "./features/auth/ForgotPasswordPage.js";
import { LoginPage } from "./features/auth/LoginPage.js";
import { RegisterPage } from "./features/auth/RegisterPage.js";
import { DevUiPage } from "./features/dev/DevUiPage.js";
import { BudgetsPage } from "./features/budgets/BudgetsPage.js";
import { HomePage } from "./features/home/HomePage.js";
import { OnboardingPage } from "./features/onboarding/OnboardingPage.js";
import { QuickAddSheet } from "./features/transactions/QuickAddSheet.js";
import { RecordsPage } from "./features/transactions/RecordsPage.js";
import { ReceiptsGalleryPage } from "./features/receipts/ReceiptsGalleryPage.js";
import { WalletsPage } from "./features/wallets/WalletsPage.js";
import { ID_TEXT } from "./i18n/id.js";
import type { LocalGoalRow, LocalTransactionRow } from "./sync/db.js";
import { useSyncStore } from "./sync/engine.js";
import {
  useLocalCategories,
  useLocalGoals,
  useLocalReceipts,
  useLocalWallets,
} from "./sync/useSyncData.js";
import { useSyncLifecycle } from "./sync/useSyncLifecycle.js";
import { restoreTransactionLocal } from "./sync/writer.js";
import { Button } from "./components/ui/index.js";

function useResolvedTheme(setting: "light" | "dark" | "system" | undefined): "light" | "dark" {
  const [searchParams] = useSearchParams();
  const queryTheme = searchParams.get("theme");
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
    };
    mq.addEventListener("change", listener);
    return () => {
      mq.removeEventListener("change", listener);
    };
  }, []);

  const resolved: "light" | "dark" =
    queryTheme === "dark" || queryTheme === "light"
      ? queryTheme
      : setting === "dark"
        ? "dark"
        : setting === "light"
          ? "light"
          : systemDark
            ? "dark"
            : "light";

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", resolved);
  }, [resolved]);

  return resolved;
}

function LoadingGate() {
  return (
    <AuthLayout title={ID_TEXT.appName} subtitle={ID_TEXT.auth.loadingAccount}>
      <Skeleton rows={3} />
    </AuthLayout>
  );
}

function BootstrapErrorGate({
  message,
  onRetry,
  onLogout,
}: {
  message: string;
  onRetry: () => void;
  onLogout: () => void;
}) {
  return (
    <AuthLayout title={ID_TEXT.appName} subtitle={ID_TEXT.tagline}>
      <StatusNotice tone="danger" message={message} />
      <div style={{ display: "flex", gap: "8px" }}>
        <Button variant="primary" fullWidth onClick={onRetry}>
          {ID_TEXT.auth.retryBootstrap}
        </Button>
        <Button variant="secondary" onClick={onLogout}>
          {ID_TEXT.common.logout}
        </Button>
      </div>
    </AuthLayout>
  );
}

function RequireAuth({
  requireOnboarded = true,
  children,
}: {
  requireOnboarded?: boolean;
  children: ReactNode;
}) {
  const { firebaseUser, me, loading, bootstrapError, retryBootstrap, signOut } = useAuth();

  if (loading) {
    return <LoadingGate />;
  }

  if (!firebaseUser) {
    return <Navigate to="/masuk" replace />;
  }

  if (bootstrapError || !me) {
    return (
      <BootstrapErrorGate
        message={bootstrapError ?? ID_TEXT.apiError}
        onRetry={() => {
          void retryBootstrap();
        }}
        onLogout={() => {
          void signOut();
        }}
      />
    );
  }

  if (requireOnboarded && me.onboardedAt === null) {
    return <Navigate to="/onboarding" replace />;
  }

  if (!requireOnboarded && me.onboardedAt !== null) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const { firebaseUser, me, loading } = useAuth();

  if (loading) {
    return <LoadingGate />;
  }

  if (firebaseUser && me) {
    return <Navigate to={me.onboardedAt === null ? "/onboarding" : "/"} replace />;
  }

  return <>{children}</>;
}

function MorePlaceholder({ theme, onOpenAdd }: { theme: "light" | "dark"; onOpenAdd: () => void }) {
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  return (
    <AppShell
      title={ID_TEXT.nav.more}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <Link
          to="/dompet"
          style={{
            minHeight: "var(--touch-min)",
            padding: "12px 14px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            textDecoration: "none",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <Wallet size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{ID_TEXT.wallets.pageTitle}</span>
        </Link>

        <Link
          to="/struk"
          style={{
            minHeight: "var(--touch-min)",
            padding: "12px 14px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            textDecoration: "none",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <Paperclip size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{ID_TEXT.receipts.pageTitle}</span>
        </Link>

        <Link
          to="/dev/ui"
          style={{
            minHeight: "var(--touch-min)",
            padding: "12px 14px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--brand)",
            textDecoration: "none",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
          }}
        >
          {ID_TEXT.devUi.openDesignPreviewLink}
        </Link>
      </div>
    </AppShell>
  );
}

function AuthenticatedWorkspace({
  section,
}: {
  section: "home" | "records" | "wallets" | "receipts" | "budget" | "more";
}) {
  useSyncLifecycle();

  const { me, getIdToken, refreshMe } = useAuth();
  const userId = me?.id ?? "";
  const theme = useResolvedTheme(me?.settings.theme);

  const { wallets } = useLocalWallets(userId, false);
  const { categories } = useLocalCategories(userId);
  const { goals } = useLocalGoals(userId, false);
  const { receipts } = useLocalReceipts(userId);

  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [autoScanTrigger, setAutoScanTrigger] = useState<boolean>(false);
  const [prefillGoal, setPrefillGoal] = useState<{
    goalId: string;
    walletId: string | null;
  } | null>(null);
  const [editingTx, setEditingTx] = useState<LocalTransactionRow | null>(null);
  const [deletedTx, setDeletedTx] = useState<LocalTransactionRow | null>(null);
  const [budgetAlertMsg, setBudgetAlertMsg] = useState<string | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const budgetAlertTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (budgetAlertTimerRef.current !== null) {
        window.clearTimeout(budgetAlertTimerRef.current);
      }
    };
  }, []);

  const handleBudgetAlert = useCallback((message: string) => {
    setBudgetAlertMsg(message);
    if (budgetAlertTimerRef.current !== null) {
      window.clearTimeout(budgetAlertTimerRef.current);
    }
    budgetAlertTimerRef.current = window.setTimeout(() => {
      setBudgetAlertMsg(null);
      budgetAlertTimerRef.current = null;
    }, 5500);
  }, []);

  const handleOpenAdd = useCallback(() => {
    setEditingTx(null);
    setPrefillGoal(null);
    setAutoScanTrigger(false);
    setSheetOpen(true);
  }, []);

  const handleLongPressAdd = useCallback(() => {
    setEditingTx(null);
    setPrefillGoal(null);
    setAutoScanTrigger(true);
    setSheetOpen(true);
  }, []);

  const handleEditTx = useCallback((tx: LocalTransactionRow) => {
    setEditingTx(tx);
    setPrefillGoal(null);
    setAutoScanTrigger(false);
    setSheetOpen(true);
  }, []);

  const handleDepositGoal = useCallback((goal: LocalGoalRow) => {
    setEditingTx(null);
    setPrefillGoal({ goalId: goal.id, walletId: goal.walletId });
    setAutoScanTrigger(false);
    setSheetOpen(true);
  }, []);

  const handleDeleted = useCallback((snapshot: LocalTransactionRow) => {
    setDeletedTx(snapshot);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = window.setTimeout(() => {
      setDeletedTx(null);
      undoTimerRef.current = null;
    }, 5000);
  }, []);

  const handleUndoDelete = useCallback(() => {
    if (!deletedTx || !userId) return;
    const toRestore = deletedTx;
    setDeletedTx(null);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    void restoreTransactionLocal(userId, toRestore);
  }, [deletedTx, userId]);

  return (
    <>
      {section === "home" ? (
        <HomePage
          theme={theme}
          onOpenAdd={handleOpenAdd}
          onLongPressAdd={handleLongPressAdd}
          onEditTx={handleEditTx}
        />
      ) : section === "records" ? (
        <RecordsPage theme={theme} onOpenAdd={handleOpenAdd} onEditTx={handleEditTx} />
      ) : section === "wallets" ? (
        <WalletsPage theme={theme} onOpenAddTx={handleOpenAdd} />
      ) : section === "receipts" ? (
        <ReceiptsGalleryPage theme={theme} onOpenAddTx={handleOpenAdd} />
      ) : section === "budget" ? (
        <BudgetsPage
          theme={theme}
          onOpenAdd={handleOpenAdd}
          onLongPressAdd={handleLongPressAdd}
          onDepositGoal={handleDepositGoal}
        />
      ) : (
        <MorePlaceholder theme={theme} onOpenAdd={handleOpenAdd} />
      )}

      {userId ? (
        <QuickAddSheet
          open={sheetOpen}
          userId={userId}
          wallets={wallets}
          categories={categories}
          goals={goals}
          receipts={receipts}
          ocrConsent={me?.settings.ocrConsent ?? "unset"}
          periodMode={me?.settings.periodMode === "payday" && me.payday ? "payday" : "calendar"}
          payday={me?.payday ?? null}
          autoScanTrigger={autoScanTrigger}
          prefillGoal={prefillGoal}
          onRefreshMe={refreshMe}
          getToken={getIdToken}
          editingTx={editingTx}
          onClose={() => {
            setSheetOpen(false);
            setAutoScanTrigger(false);
            setPrefillGoal(null);
          }}
          onDeleted={handleDeleted}
          onBudgetAlert={handleBudgetAlert}
        />
      ) : null}

      <Toast
        open={deletedTx !== null}
        message={ID_TEXT.tx.deletedToast}
        actionLabel={ID_TEXT.common.undo}
        onAction={handleUndoDelete}
        onDismiss={() => {
          setDeletedTx(null);
        }}
      />

      <Toast
        open={budgetAlertMsg !== null && deletedTx === null}
        message={budgetAlertMsg ?? ""}
        onDismiss={() => {
          setBudgetAlertMsg(null);
        }}
      />
    </>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/masuk"
        element={
          <RedirectIfAuthenticated>
            <LoginPage />
          </RedirectIfAuthenticated>
        }
      />
      <Route
        path="/daftar"
        element={
          <RedirectIfAuthenticated>
            <RegisterPage />
          </RedirectIfAuthenticated>
        }
      />
      <Route path="/lupa-password" element={<ForgotPasswordPage />} />
      <Route path="/auth/aksi" element={<AuthActionPage />} />
      <Route
        path="/onboarding"
        element={
          <RequireAuth requireOnboarded={false}>
            <OnboardingPage />
          </RequireAuth>
        }
      />
      <Route
        path="/"
        element={
          <RequireAuth>
            <AuthenticatedWorkspace section="home" />
          </RequireAuth>
        }
      />
      <Route
        path="/catatan"
        element={
          <RequireAuth>
            <AuthenticatedWorkspace section="records" />
          </RequireAuth>
        }
      />
      <Route
        path="/dompet"
        element={
          <RequireAuth>
            <AuthenticatedWorkspace section="wallets" />
          </RequireAuth>
        }
      />
      <Route
        path="/struk"
        element={
          <RequireAuth>
            <AuthenticatedWorkspace section="receipts" />
          </RequireAuth>
        }
      />
      <Route
        path="/anggaran"
        element={
          <RequireAuth>
            <AuthenticatedWorkspace section="budget" />
          </RequireAuth>
        }
      />
      <Route
        path="/lainnya"
        element={
          <RequireAuth>
            <AuthenticatedWorkspace section="more" />
          </RequireAuth>
        }
      />
      <Route path="/dev/ui" element={<DevUiPage />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
