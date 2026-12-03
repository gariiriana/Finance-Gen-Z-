import { RefreshCw } from "lucide-react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Button } from "../components/ui/index.js";
import { ID_TEXT } from "../i18n/id.js";

export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) {
    return null;
  }

  return (
    <div
      role="status"
      style={{
        position: "fixed",
        top: "12px",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1200,
        width: "min(440px, calc(100vw - 24px))",
        padding: "10px 14px",
        borderRadius: "var(--radius)",
        border: "1px solid var(--brand)",
        backgroundColor: "var(--surface)",
        color: "var(--text)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.14)",
      }}
    >
      <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
        {ID_TEXT.pwa.updateAvailable}
      </span>
      <Button
        variant="primary"
        icon={<RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />}
        onClick={() => {
          void updateServiceWorker(true);
        }}
      >
        {ID_TEXT.pwa.reloadButton}
      </Button>
    </div>
  );
}
