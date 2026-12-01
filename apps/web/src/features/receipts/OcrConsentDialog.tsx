import { useState } from "react";
import { BottomSheet, Button, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { apiFetch } from "../../lib/api.js";

export interface OcrConsentDialogProps {
  open: boolean;
  getToken: () => Promise<string>;
  onResolved: (choice: "granted" | "local-only") => void;
  onClose: () => void;
}

export function OcrConsentDialog({ open, getToken, onResolved, onClose }: OcrConsentDialogProps) {
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  async function saveChoice(choice: "granted" | "local-only"): Promise<void> {
    setError(null);
    setSaving(true);
    try {
      await apiFetch("/api/me", getToken, {
        method: "PATCH",
        body: JSON.stringify({ settings: { ocrConsent: choice } }),
      });
      onResolved(choice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan pilihan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title={ID_TEXT.ocr.consentTitle}>
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        {error ? <StatusNotice tone="danger" message={error} /> : null}

        <p
          style={{
            margin: 0,
            fontSize: "var(--text-base)",
            lineHeight: 1.55,
            color: "var(--text)",
          }}
        >
          {ID_TEXT.ocr.consentBody}
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <Button
            variant="primary"
            fullWidth
            disabled={saving}
            onClick={() => {
              void saveChoice("granted");
            }}
          >
            {ID_TEXT.ocr.consentAccept}
          </Button>
          <Button
            variant="secondary"
            fullWidth
            disabled={saving}
            onClick={() => {
              void saveChoice("local-only");
            }}
          >
            {ID_TEXT.ocr.consentLocalOnly}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
