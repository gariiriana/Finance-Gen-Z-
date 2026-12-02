import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api.js";
import { ID_TEXT } from "../../i18n/id.js";

const MAX_RECORD_SECONDS = 60;
const MAX_AUDIO_BYTES = 1_048_576;

export type VoiceEngineKind = "web-speech" | "whisper" | "unsupported";
export type VoiceState = "idle" | "recording" | "transcribing";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function detectVoiceEngine(): VoiceEngineKind {
  if (getSpeechRecognitionCtor()) return "web-speech";
  if (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    "mediaDevices" in navigator
  ) {
    return "whisper";
  }
  return "unsupported";
}

export interface UseVoiceRecorderOptions {
  getToken: () => Promise<string>;
  onTranscript: (text: string, isFinal: boolean) => void;
}

export function useVoiceRecorder({ getToken, onTranscript }: UseVoiceRecorderOptions) {
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [engineKind] = useState<VoiceEngineKind>(() => detectVoiceEngine());

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const lastTranscriptRef = useRef("");

  const cleanupResources = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    recognitionRef.current = null;
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      recognitionRef.current?.abort();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      cleanupResources();
    };
  }, [cleanupResources]);

  const stopRecording = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  }, []);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    lastTranscriptRef.current = "";
    if (recognitionRef.current) {
      recognitionRef.current.abort();
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    cleanupResources();
    setVoiceState("idle");
    setElapsedSec(0);
  }, [cleanupResources]);

  const startTimer = useCallback(() => {
    setElapsedSec(0);
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= MAX_RECORD_SECONDS) {
          stopRecording();
        }
        return next;
      });
    }, 1000);
  }, [stopRecording]);

  const startWhisperFallback = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !("mediaDevices" in navigator) ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMsg(ID_TEXT.voice.unsupportedNotice);
      setVoiceState("idle");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      mediaStreamRef.current = stream;

      const preferredType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = preferredType
        ? new MediaRecorder(stream, { mimeType: preferredType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        cleanupResources();

        if (wasCancelled) {
          setVoiceState("idle");
          setElapsedSec(0);
          return;
        }

        if (blob.size === 0 || blob.size > MAX_AUDIO_BYTES) {
          setErrorMsg(
            blob.size === 0 ? ID_TEXT.voice.emptySpeechError : "Rekaman suara melebihi 1 MB.",
          );
          setVoiceState("idle");
          setElapsedSec(0);
          return;
        }

        setVoiceState("transcribing");
        void (async () => {
          try {
            const form = new FormData();
            form.append("audio", blob, "voice.webm");
            const data = await apiFetch<{ text?: string }>("/api/ai/transcribe", getToken, {
              method: "POST",
              body: form,
            });
            const text = (data.text ?? "").trim();
            if (!text) {
              setErrorMsg(ID_TEXT.voice.emptySpeechError);
            } else {
              onTranscript(text, true);
            }
          } catch (err: unknown) {
            setErrorMsg(err instanceof Error ? err.message : ID_TEXT.voice.networkError);
          } finally {
            setVoiceState("idle");
            setElapsedSec(0);
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      setVoiceState("recording");
      startTimer();
      recorder.start();
    } catch (err: unknown) {
      cleanupResources();
      setVoiceState("idle");
      const msg =
        err instanceof DOMException &&
        (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")
          ? ID_TEXT.voice.micDeniedError
          : ID_TEXT.voice.networkError;
      setErrorMsg(msg);
    }
  }, [cleanupResources, getToken, onTranscript, startTimer]);

  const startRecording = useCallback(() => {
    setErrorMsg(null);
    cancelledRef.current = false;
    lastTranscriptRef.current = "";

    const Ctor = getSpeechRecognitionCtor();
    if (Ctor) {
      try {
        const rec = new Ctor();
        rec.lang = "id-ID";
        rec.interimResults = true;
        rec.continuous = false;

        rec.onresult = (ev) => {
          let combined = "";
          let anyFinal = false;
          for (let i = 0; i < ev.results.length; i += 1) {
            const r = ev.results[i];
            const piece = r?.[0]?.transcript ?? "";
            if (piece) combined += (combined ? " " : "") + piece;
            if (r?.isFinal) anyFinal = true;
          }
          const clean = combined.trim();
          lastTranscriptRef.current = clean;
          if (clean) {
            onTranscript(clean, anyFinal);
          }
        };

        rec.onerror = (ev) => {
          const code = ev.error;
          cleanupResources();
          setVoiceState("idle");
          setElapsedSec(0);
          if (cancelledRef.current) return;

          if (code === "not-allowed" || code === "service-not-allowed") {
            setErrorMsg(ID_TEXT.voice.micDeniedError);
            return;
          }
          if (code === "no-speech") {
            setErrorMsg(ID_TEXT.voice.emptySpeechError);
            return;
          }
          if (code === "network" || code === "audio-capture") {
            // Fall back smoothly to MediaRecorder + Whisper STT when Web Speech fails
            void startWhisperFallback();
            return;
          }
          setErrorMsg(ID_TEXT.voice.networkError);
        };

        rec.onend = () => {
          const wasCancelled = cancelledRef.current;
          const finalText = lastTranscriptRef.current;
          cleanupResources();
          setVoiceState("idle");
          setElapsedSec(0);
          if (!wasCancelled && finalText) {
            onTranscript(finalText, true);
          }
        };

        recognitionRef.current = rec;
        setVoiceState("recording");
        startTimer();
        rec.start();
        return;
      } catch {
        // Fallback to MediaRecorder if Web Speech constructor throws
      }
    }

    void startWhisperFallback();
  }, [cleanupResources, onTranscript, startTimer, startWhisperFallback]);

  return {
    voiceState,
    elapsedSec,
    maxSeconds: MAX_RECORD_SECONDS,
    errorMsg,
    engineKind,
    clearError: () => {
      setErrorMsg(null);
    },
    startRecording,
    stopRecording,
    cancelRecording,
  };
}
