import type { ReactNode } from "react";
import { BrandLogo } from "../../components/ui/BrandLogo.js";
import { ID_TEXT } from "../../i18n/id.js";

function useActiveTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark") return "dark";
  if (attr === "light") return "light";
  return typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const theme = useActiveTheme();

  return (
    <main
      style={{
        minHeight: "100dvh",
        backgroundColor: "var(--bg)",
        color: "var(--text)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px 16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "420px",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          padding: "24px 20px",
          display: "flex",
          flexDirection: "column",
          gap: "20px",
        }}
      >
        <div
          style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "8px" }}
        >
          <BrandLogo variant="full" size="auth" theme={theme} />
          <h1 style={{ margin: "4px 0 0", fontSize: "var(--text-xl)", fontWeight: 600 }}>
            {title}
          </h1>
          <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
            {subtitle}
          </p>
        </div>

        {children}

        <p
          style={{
            margin: "4px 0 0",
            fontSize: "var(--text-xs)",
            color: "var(--text-3)",
            textAlign: "center",
          }}
        >
          {ID_TEXT.appName} · {ID_TEXT.tagline}
        </p>
      </div>
    </main>
  );
}
