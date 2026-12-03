import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalCategoryRow, LocalWalletRow } from "../../sync/db.js";
import { deleteTransactionLocal, upsertTransactionLocal } from "../../sync/writer.js";

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const STEP_STORAGE_PREFIX = "fgzm:tutorial-step:";

const TOUR_SELECTORS: ReadonlyArray<string | null> = [
  null,
  '[data-tour="total-balance"]',
  '[data-tour="quick-add-btn"]',
  '[data-tour="voice-and-keypad-area"]',
  '[data-tour="scan-receipt-btn"]',
  '[data-tour="nav-records"]',
  '[data-tour="nav-budgets"]',
  '[data-tour="nav-more"]',
  null,
];

function findVisibleTarget(selector: string | null): Element | null {
  if (!selector || typeof document === "undefined") return null;
  const matches = Array.from(document.querySelectorAll(selector));
  for (const el of matches) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

export interface TutorialOverlayProps {
  open: boolean;
  userId: string;
  isReplay: boolean;
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
  onSetSheetOpen: (open: boolean) => void;
  onComplete: () => Promise<void> | void;
  onCloseReplay?: () => void;
}

export function TutorialOverlay({
  open,
  userId,
  isReplay,
  wallets,
  categories,
  onSetSheetOpen,
  onComplete,
  onCloseReplay,
}: TutorialOverlayProps) {
  const totalSteps = ID_TEXT.tutorial.steps.length;
  const storageKey = `${STEP_STORAGE_PREFIX}${userId}`;

  const [stepIndex, setStepIndex] = useState<number>(() => {
    if (!userId || typeof window === "undefined" || isReplay) return 0;
    const saved = Number.parseInt(window.localStorage.getItem(storageKey) ?? "0", 10);
    return Number.isFinite(saved) && saved >= 0 && saved < totalSteps ? saved : 0;
  });

  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [practiceTxId, setPracticeTxId] = useState<string | null>(null);
  const [practiceNote, setPracticeNote] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  const reducedMotion = useMemo(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  // Persist current step for mid-tour resume (PRD F13)
  useEffect(() => {
    if (!open || !userId || isReplay || typeof window === "undefined") return;
    window.localStorage.setItem(storageKey, String(stepIndex));
  }, [open, userId, isReplay, storageKey, stepIndex]);

  // Synchronize QuickAddSheet open state on steps 3 and 4
  useEffect(() => {
    if (!open) return;
    const needsSheet = stepIndex === 3 || stepIndex === 4;
    onSetSheetOpen(needsSheet);
  }, [open, stepIndex, onSetSheetOpen]);

  const measureTarget = useCallback(() => {
    if (!open) return;
    const selector = TOUR_SELECTORS[stepIndex] ?? null;
    const el = findVisibleTarget(selector);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    const pad = 6;
    setTargetRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: Math.min(window.innerHeight - 8, r.height + pad * 2),
    });
  }, [open, stepIndex]);

  useEffect(() => {
    if (!open) return;
    const rafId = window.requestAnimationFrame(measureTarget);
    const t1 = window.setTimeout(measureTarget, 80);
    const t2 = window.setTimeout(measureTarget, 240);

    const onUpdate = () => {
      measureTarget();
    };
    window.addEventListener("resize", onUpdate);
    window.addEventListener("scroll", onUpdate, true);
    window.addEventListener("orientationchange", onUpdate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("resize", onUpdate);
      window.removeEventListener("scroll", onUpdate, true);
      window.removeEventListener("orientationchange", onUpdate);
    };
  }, [open, stepIndex, measureTarget]);

  if (!open) {
    return null;
  }

  const stepDef = ID_TEXT.tutorial.steps[stepIndex] ?? ID_TEXT.tutorial.steps[0];
  const isLastStep = stepIndex === totalSteps - 1;
  const currentSelector = TOUR_SELECTORS[stepIndex] ?? null;

  const vpHeight = typeof window === "undefined" ? 800 : window.innerHeight;
  const vpWidth = typeof window === "undefined" ? 1280 : window.innerWidth;
  const cardWidth = Math.min(352, vpWidth - 24);

  // Position tooltip card cleanly above or below spotlighted element (or centered if no target)
  let cardTop: number | undefined;
  let cardBottom: number | undefined;
  let cardLeft = Math.max(12, Math.round((vpWidth - cardWidth) / 2));

  if (targetRect) {
    const spaceBelow = vpHeight - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    if (spaceBelow >= 230 || spaceBelow >= spaceAbove) {
      cardTop = Math.min(vpHeight - 230, targetRect.top + targetRect.height + 12);
    } else {
      cardBottom = Math.min(vpHeight - 16, vpHeight - targetRect.top + 12);
    }
    cardLeft = Math.max(12, Math.min(vpWidth - cardWidth - 12, targetRect.left));
  } else {
    cardTop = Math.max(16, Math.round((vpHeight - 260) / 2));
  }

  async function handleCreateSamplePractice() {
    if (!userId || practiceTxId) return;
    const defaultWallet = wallets.find((w) => !w.archived && w.deleted === 0);
    const defaultCat = categories.find(
      (c) => !c.archived && c.deleted === 0 && c.kind === "expense",
    );
    if (!defaultWallet || !defaultCat) {
      setPracticeNote("Contoh latihan siap (Rp15.000 · akan terhapus otomatis).");
      return;
    }

    const created = await upsertTransactionLocal(userId, {
      type: "expense",
      amount: 15_000,
      walletId: defaultWallet.id,
      toWalletId: null,
      categoryId: defaultCat.id,
      note: "[Contoh Tutorial] Kopi latihan",
      merchant: "Tutorial",
      items: [],
      occurredAt: Date.now(),
      receiptIds: [],
      source: "manual",
    });
    setPracticeTxId(created.id);
    setPracticeNote("Transaksi contoh Rp15.000 tercatat (akan dihapus otomatis setelah Selesai).");
  }

  async function handleFinishTour() {
    if (finishing) return;
    setFinishing(true);
    try {
      onSetSheetOpen(false);
      if (practiceTxId && userId) {
        await deleteTransactionLocal(userId, practiceTxId);
        setPracticeTxId(null);
      }
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(storageKey);
      }
      await onComplete();
    } finally {
      setFinishing(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ID_TEXT.tutorial.stepCounter(stepIndex + 1, totalSteps)}
      data-tutorial-step={stepIndex + 1}
      data-tutorial-target={currentSelector ?? "center"}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
      }}
    >
      {/* Dimmed backdrop blocking clicks outside active card */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          backgroundColor: targetRect ? "transparent" : "rgba(20, 16, 15, 0.65)",
          pointerEvents: "auto",
        }}
      />

      {targetRect ? (
        <div
          aria-hidden="true"
          data-testid="tutorial-spotlight-box"
          style={{
            position: "fixed",
            top: `${String(targetRect.top)}px`,
            left: `${String(targetRect.left)}px`,
            width: `${String(targetRect.width)}px`,
            height: `${String(targetRect.height)}px`,
            borderRadius: "var(--radius)",
            border: "2px solid var(--brand)",
            boxShadow: "0 0 0 9999px rgba(20, 16, 15, 0.65)",
            transition: reducedMotion ? "none" : "all 180ms ease-out",
            pointerEvents: "none",
          }}
        />
      ) : null}

      <div
        style={{
          position: "fixed",
          ...(cardTop !== undefined ? { top: `${String(cardTop)}px` } : {}),
          ...(cardBottom !== undefined ? { bottom: `${String(cardBottom)}px` } : {}),
          left: `${String(cardLeft)}px`,
          width: `${String(cardWidth)}px`,
          maxHeight: "calc(100vh - 24px)",
          overflowY: "auto",
          padding: "16px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          color: "var(--text)",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.24)",
          transition: reducedMotion ? "none" : "top 180ms ease-out, bottom 180ms ease-out",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span
            className="tabular-nums"
            style={{ fontSize: "16px", fontWeight: 700, color: "var(--brand)" }}
          >
            {`${ID_TEXT.tutorial.stepCounter(stepIndex + 1, totalSteps)} · ${stepDef.title}`}
          </span>
          {isReplay && onCloseReplay ? (
            <button
              type="button"
              onClick={() => {
                onSetSheetOpen(false);
                onCloseReplay();
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface-2)",
                color: "var(--text)",
                fontSize: "14px",
                cursor: "pointer",
              }}
            >
              {ID_TEXT.tutorial.closeReplay}
            </button>
          ) : null}
        </div>

        <p style={{ margin: 0, fontSize: "16px", lineHeight: 1.5, color: "var(--text)" }}>
          {stepDef.body}
        </p>

        {practiceNote ? <StatusNotice tone="neutral" message={practiceNote} /> : null}

        {isLastStep ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <Button
              type="button"
              variant="secondary"
              disabled={Boolean(practiceTxId) || finishing}
              onClick={() => {
                void handleCreateSamplePractice();
              }}
            >
              {ID_TEXT.tutorial.useSample}
            </Button>
          </div>
        ) : null}

        <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
          <Button
            type="button"
            variant="secondary"
            disabled={stepIndex === 0 || finishing}
            onClick={() => {
              setStepIndex((prev) => Math.max(0, prev - 1));
            }}
          >
            {ID_TEXT.tutorial.back}
          </Button>

          {isLastStep ? (
            <Button
              type="button"
              variant="primary"
              disabled={finishing}
              onClick={() => {
                void handleFinishTour();
              }}
            >
              {ID_TEXT.tutorial.finish}
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
              }}
            >
              {ID_TEXT.tutorial.next}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
