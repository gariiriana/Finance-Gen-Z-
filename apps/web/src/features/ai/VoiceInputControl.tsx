import { Mic, Square, X } from "lucide-react";
import { useState } from "react";
import { Button, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { useVoiceRecorder } from "./useVoiceRecorder.js";

const MIC_HINT_ACK_KEY = "fgzm:mic-hint-ack";

export interface VoiceInputControlProps {
  getToken: () => Promise<string>;
  disabled?: boolean;
  compact?: boolean;
  onTranscript: (text: string, isFinal: boolean) => void;
}

export function VoiceInputControl({
  getToken,
  disabled = false,
  compact = false,
  onTranscript,
}: VoiceInputControlProps) {
  const {
    voiceState,
    elapsedSec,
    maxSeconds,
    errorMsg,
    engineKind,
    clearError,
    startRecording,
    stopRecording,
    cancelRecording,
  } = useVoiceRecorder({ getToken, onTranscript });

  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);

  const formattedTime = `00:${String(elapsedSec).padStart(2, "0")} / 01:00`;

  function handleMicClick() {
    clearError();
    if (voiceState === "recording") {
      stopRecording();
      return;
    }
    if (voiceState === "transcribing" || disabled) return;

    const alreadyAck =
      typeof window !== "undefined" && window.localStorage.getItem(MIC_HINT_ACK_KEY) === "1";
    if (!alreadyAck) {
      setShowPermissionPrompt(true);
      return;
    }
    startRecording();
  }

  function handleConfirmPermission() {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(MIC_HINT_ACK_KEY, "1");
    }
    setShowPermissionPrompt(false);
    startRecording();
  }

  if (engineKind === "unsupported") {
    return null;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      {showPermissionPrompt ? (
        <div
          role="region"
          aria-label={ID_TEXT.voice.micTitle}
          style={{
            padding: "10px 12px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface-2)",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text)" }}>
            {ID_TEXT.voice.permissionNote}
          </p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Button variant="primary" onClick={handleConfirmPermission}>
              {ID_TEXT.voice.startRecording}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShowPermissionPrompt(false);
              }}
            >
              {ID_TEXT.common.cancel}
            </Button>
          </div>
        </div>
      ) : null}

      {voiceState === "recording" ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            padding: "8px 12px",
            borderRadius: "var(--radius)",
            border: "1.5px solid var(--brand)",
            backgroundColor: "var(--brand-soft)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <span
              aria-hidden="true"
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "50%",
                backgroundColor: "var(--brand)",
                flexShrink: 0,
              }}
            />
            <span
              className="tabular-nums"
              style={{ fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--text)" }}
            >
              {formattedTime}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Button
              variant="primary"
              aria-label={ID_TEXT.voice.stopRecording}
              icon={<Square size={14} strokeWidth={2} aria-hidden="true" />}
              onClick={stopRecording}
            >
              {ID_TEXT.voice.stopRecording}
            </Button>
            <Button
              variant="secondary"
              aria-label={ID_TEXT.voice.cancelRecording}
              icon={<X size={14} strokeWidth={2} aria-hidden="true" />}
              onClick={cancelRecording}
            >
              {compact ? "" : ID_TEXT.voice.cancelRecording}
            </Button>
          </div>
        </div>
      ) : voiceState === "transcribing" ? (
        <StatusNotice tone="neutral" message={ID_TEXT.voice.transcribing} />
      ) : (
        <Button
          type="button"
          variant="secondary"
          disabled={disabled}
          aria-label={ID_TEXT.voice.buttonLabel}
          icon={<Mic size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={handleMicClick}
        >
          {compact ? "" : ID_TEXT.voice.buttonLabel}
        </Button>
      )}

      {errorMsg ? <StatusNotice tone="warn" message={errorMsg} /> : null}
      {voiceState === "recording" ? (
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
          {`${ID_TEXT.voice.holdOrTapHint} (${String(maxSeconds - elapsedSec)} dtk tersisa)`}
        </span>
      ) : null}
    </div>
  );
}
