import { useEffect, useState } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router";
import { AppShell, EmptyState } from "./components/ui/index.js";
import { DevUiPage } from "./features/dev/DevUiPage.js";
import { ID_TEXT } from "./i18n/id.js";

type HealthState = "checking" | "ok" | "error";

function HomePlaceholder() {
  const [health, setHealth] = useState<HealthState>("checking");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/health")
      .then((res) => {
        if (!res.ok) throw new Error("Health check failed");
        return res.json() as Promise<{ ok?: boolean }>;
      })
      .then((data) => {
        if (!cancelled) {
          setHealth(data.ok ? "ok" : "error");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHealth("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const statusText =
    health === "checking"
      ? ID_TEXT.apiChecking
      : health === "ok"
        ? ID_TEXT.apiReady
        : ID_TEXT.apiError;

  return (
    <AppShell title={ID_TEXT.appName}>
      <p style={{ margin: "0 0 12px", color: "var(--text-2)" }}>{ID_TEXT.tagline}</p>
      <p data-testid="health-status" style={{ margin: "0 0 16px" }}>
        {statusText}
      </p>
      <Link to="/dev/ui" style={{ color: "var(--brand)", fontWeight: 600 }}>
        {ID_TEXT.devUi.openDesignPreviewLink}
      </Link>
    </AppShell>
  );
}

function ComingSoonSection({ title }: { title: string }) {
  return (
    <AppShell title={title}>
      <EmptyState
        message={ID_TEXT.common.exampleEmptyTitle}
        actionLabel={ID_TEXT.devUi.openDesignPreviewLink}
        onAction={() => {
          window.location.assign("/dev/ui");
        }}
      />
    </AppShell>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePlaceholder />} />
      <Route path="/catatan" element={<ComingSoonSection title={ID_TEXT.nav.records} />} />
      <Route path="/anggaran" element={<ComingSoonSection title={ID_TEXT.nav.budget} />} />
      <Route path="/lainnya" element={<ComingSoonSection title={ID_TEXT.nav.more} />} />
      <Route path="/dev/ui" element={<DevUiPage />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
