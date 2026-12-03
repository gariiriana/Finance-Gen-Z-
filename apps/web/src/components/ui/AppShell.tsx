import { Home, ListOrdered, Menu, PieChart, Plus } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { NavLink } from "react-router";
import { ID_TEXT } from "../../i18n/id.js";
import { BrandLogo } from "./BrandLogo.js";
import { SyncIndicator, type SyncStatus } from "./StatusNotice.js";

export interface AppShellProps {
  title?: string;
  theme?: "light" | "dark";
  syncStatus?: SyncStatus;
  pendingCount?: number;
  onAddClick?: () => void;
  onAddLongPress?: () => void;
  headerRight?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  title,
  theme = "light",
  syncStatus = "saved",
  pendingCount = 0,
  onAddClick,
  onAddLongPress,
  headerRight,
  children,
}: AppShellProps) {
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef<boolean>(false);

  function startLongPress(): void {
    if (!onAddLongPress) return;
    longPressFiredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      onAddLongPress();
    }, 500);
  }

  function clearLongPress(): void {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function handleAddButtonClick(): void {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    onAddClick?.();
  }
  return (
    <div className="fgzm-shell">
      <aside className="fgzm-sidebar" aria-label="Navigasi utama">
        <BrandLogo variant="full" size="header" theme={theme} />
        {onAddClick ? (
          <button
            type="button"
            data-tour="quick-add-btn"
            onClick={handleAddButtonClick}
            onPointerDown={startLongPress}
            onPointerUp={clearLongPress}
            onPointerLeave={clearLongPress}
            onPointerCancel={clearLongPress}
            style={{
              minHeight: "var(--touch-min)",
              padding: "0 14px",
              borderRadius: "var(--radius)",
              border: 0,
              backgroundColor: "var(--brand)",
              color: "var(--on-brand)",
              fontWeight: 600,
              fontSize: "var(--text-sm)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              cursor: "pointer",
            }}
          >
            <Plus size={18} strokeWidth={2} aria-hidden="true" />
            <span>{ID_TEXT.nav.add}</span>
          </button>
        ) : null}
        <nav className="fgzm-sidebar-nav">
          <NavLink to="/" end className="fgzm-sidebar-link" data-tour="nav-home">
            <Home size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{ID_TEXT.nav.home}</span>
          </NavLink>
          <NavLink to="/catatan" className="fgzm-sidebar-link" data-tour="nav-records">
            <ListOrdered size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{ID_TEXT.nav.records}</span>
          </NavLink>
          <NavLink to="/anggaran" className="fgzm-sidebar-link" data-tour="nav-budgets">
            <PieChart size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{ID_TEXT.nav.budget}</span>
          </NavLink>
          <NavLink to="/lainnya" className="fgzm-sidebar-link" data-tour="nav-more">
            <Menu size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{ID_TEXT.nav.more}</span>
          </NavLink>
          {import.meta.env.DEV ? (
            <NavLink to="/dev/ui" className="fgzm-sidebar-link">
              <span>{ID_TEXT.nav.designSystem}</span>
            </NavLink>
          ) : null}
        </nav>
      </aside>

      <main className="fgzm-main">
        <header className="fgzm-header">
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
            <BrandLogo variant="monogram" size="header" theme={theme} />
            <div style={{ minWidth: 0 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: "var(--text-lg)",
                  fontWeight: 600,
                  color: "var(--text)",
                }}
              >
                {title ?? ID_TEXT.appName}
              </h1>
              <SyncIndicator status={syncStatus} pendingCount={pendingCount} />
            </div>
          </div>
          {headerRight ? <div>{headerRight}</div> : null}
        </header>

        {children}
      </main>

      <nav
        className="fgzm-bottom-nav"
        aria-label="Navigasi bawah"
        style={onAddClick ? undefined : { gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
      >
        <NavLink to="/" end className="fgzm-nav-item" data-tour="nav-home">
          <Home size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{ID_TEXT.nav.home}</span>
        </NavLink>
        <NavLink to="/catatan" className="fgzm-nav-item" data-tour="nav-records">
          <ListOrdered size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{ID_TEXT.nav.records}</span>
        </NavLink>
        {onAddClick ? (
          <div className="fgzm-fab-wrap">
            <button
              type="button"
              data-tour="quick-add-btn"
              className="fgzm-fab-btn"
              aria-label={ID_TEXT.nav.add}
              onClick={handleAddButtonClick}
              onPointerDown={startLongPress}
              onPointerUp={clearLongPress}
              onPointerLeave={clearLongPress}
              onPointerCancel={clearLongPress}
            >
              <Plus size={24} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="fgzm-fab-label">{ID_TEXT.nav.add}</span>
          </div>
        ) : null}
        <NavLink to="/anggaran" className="fgzm-nav-item" data-tour="nav-budgets">
          <PieChart size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{ID_TEXT.nav.budget}</span>
        </NavLink>
        <NavLink to="/lainnya" className="fgzm-nav-item" data-tour="nav-more">
          <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{ID_TEXT.nav.more}</span>
        </NavLink>
      </nav>
    </div>
  );
}
