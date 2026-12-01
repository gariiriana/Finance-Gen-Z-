import { LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from "react-router";
import { AppShell, Button, EmptyState, Skeleton, StatusNotice } from "./components/ui/index.js";
import { AuthActionPage } from "./features/auth/AuthActionPage.js";
import { AuthLayout } from "./features/auth/AuthLayout.js";
import { AuthProvider, useAuth } from "./features/auth/AuthProvider.js";
import { ForgotPasswordPage } from "./features/auth/ForgotPasswordPage.js";
import { LoginPage } from "./features/auth/LoginPage.js";
import { RegisterPage } from "./features/auth/RegisterPage.js";
import { DevUiPage } from "./features/dev/DevUiPage.js";
import { OnboardingPage } from "./features/onboarding/OnboardingPage.js";
import { ID_TEXT } from "./i18n/id.js";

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

function HomePlaceholder() {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();

  return (
    <AppShell
      title={me ? ID_TEXT.home.greeting(me.displayName) : ID_TEXT.appName}
      headerRight={
        <Button
          variant="secondary"
          icon={<LogOut size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={() => {
            void signOut().then(() => navigate("/masuk", { replace: true }));
          }}
        >
          {ID_TEXT.common.logout}
        </Button>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        <p style={{ margin: 0, color: "var(--text-2)" }}>
          {ID_TEXT.home.onboardingReadyNote} {me?.handle ? `@${me.handle} · ` : ""}
          {me ? ID_TEXT.home.shardInfo(me.shard) : ""}
        </p>

        <StatusNotice
          tone={me?.emailVerified ? "neutral" : "warn"}
          message={
            me?.emailVerified ? ID_TEXT.home.emailVerifiedBadge : ID_TEXT.home.emailUnverifiedBadge
          }
        />

        <div>
          <Link to="/dev/ui" style={{ color: "var(--brand)", fontWeight: 600 }}>
            {ID_TEXT.devUi.openDesignPreviewLink}
          </Link>
        </div>
      </div>
    </AppShell>
  );
}

function ComingSoonSection({ title }: { title: string }) {
  const navigate = useNavigate();
  return (
    <AppShell title={title}>
      <EmptyState
        message={ID_TEXT.common.exampleEmptyTitle}
        actionLabel={ID_TEXT.devUi.openDesignPreviewLink}
        onAction={() => {
          void navigate("/dev/ui");
        }}
      />
    </AppShell>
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
            <HomePlaceholder />
          </RequireAuth>
        }
      />
      <Route
        path="/catatan"
        element={
          <RequireAuth>
            <ComingSoonSection title={ID_TEXT.nav.records} />
          </RequireAuth>
        }
      />
      <Route
        path="/anggaran"
        element={
          <RequireAuth>
            <ComingSoonSection title={ID_TEXT.nav.budget} />
          </RequireAuth>
        }
      />
      <Route
        path="/lainnya"
        element={
          <RequireAuth>
            <ComingSoonSection title={ID_TEXT.nav.more} />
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
