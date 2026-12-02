import { ChevronRight, LogOut, Palette, Paperclip, User as UserIcon, Wallet } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { AppShell, Button } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { useSyncStore } from "../../sync/engine.js";
import { useAuth } from "../auth/AuthProvider.js";
import { AvatarImage } from "../profile/AvatarImage.js";

export interface MorePageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
}

export function MorePage({ theme, onOpenAdd, onLongPressAdd }: MorePageProps) {
  const { me, getIdToken, signOut } = useAuth();
  const navigate = useNavigate();
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);

  const items = [
    {
      to: "/profil",
      label: ID_TEXT.more.profileLink,
      desc: ID_TEXT.more.profileDesc,
      icon: UserIcon,
    },
    {
      to: "/dompet",
      label: ID_TEXT.wallets.pageTitle,
      desc: ID_TEXT.more.walletsDesc,
      icon: Wallet,
    },
    {
      to: "/struk",
      label: ID_TEXT.receipts.pageTitle,
      desc: ID_TEXT.more.receiptsDesc,
      icon: Paperclip,
    },
    {
      to: "/dev/ui",
      label: ID_TEXT.devUi.pageTitle,
      desc: ID_TEXT.more.designDesc,
      icon: Palette,
    },
  ] as const;

  return (
    <AppShell
      title={ID_TEXT.nav.more}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {me ? (
          <Link
            to="/profil"
            style={{
              padding: "16px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              textDecoration: "none",
              color: "var(--text)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
              <AvatarImage
                userId={me.id}
                displayName={me.displayName}
                photoSource={me.photoSource}
                googlePhotoUrl={me.googlePhotoUrl}
                getToken={getIdToken}
                size={48}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
                <strong style={{ fontSize: "var(--text-base)" }}>{me.displayName}</strong>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  {me.handle ? `@${me.handle}` : me.email}
                </span>
              </div>
            </div>
            <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        ) : null}

        <div
          style={{
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            overflow: "hidden",
          }}
        >
          {items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  padding: "14px 16px",
                  minHeight: "56px",
                  borderTop: idx > 0 ? "1px solid var(--border)" : "none",
                  textDecoration: "none",
                  color: "var(--text)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                    <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
                      {item.label}
                    </span>
                    <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                      {item.desc}
                    </span>
                  </div>
                </div>
                <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            );
          })}
        </div>

        <Button
          variant="secondary"
          icon={<LogOut size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={() => {
            void signOut().then(() => navigate("/masuk", { replace: true }));
          }}
        >
          {ID_TEXT.common.logout}
        </Button>
      </div>
    </AppShell>
  );
}
