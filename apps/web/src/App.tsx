import { useEffect, useState } from "react";
import { ID_TEXT } from "./i18n/id.js";

type HealthState = "checking" | "ok" | "error";

export function App() {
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
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        backgroundColor: "#FBF8F4",
        color: "#1F1716",
        minHeight: "100vh",
        padding: "24px",
      }}
    >
      <h1 style={{ fontSize: "24px", margin: "0 0 8px" }}>{ID_TEXT.appName}</h1>
      <p style={{ margin: "0 0 16px", color: "#6B5E59" }}>{ID_TEXT.tagline}</p>
      <p data-testid="health-status">{statusText}</p>
    </main>
  );
}
