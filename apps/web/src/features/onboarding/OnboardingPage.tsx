import {
  DEFAULT_WALLET_NAME,
  MAX_TRANSACTION_AMOUNT,
  validateHandle,
  type MeResponse,
} from "@fgzm/shared";
import { useEffect, useState, type SyntheticEvent } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  Input,
  MoneyText,
  NumericKeypad,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { apiFetch } from "../../lib/api.js";
import { AuthLayout } from "../auth/AuthLayout.js";
import { useAuth } from "../auth/AuthProvider.js";

type HandleStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "available"; handle: string }
  | { state: "taken"; handle: string }
  | { state: "invalid"; message: string };

export function OnboardingPage() {
  const { me, getIdToken, refreshMe } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [displayName, setDisplayName] = useState(me?.displayName ?? "");
  const [handleInput, setHandleInput] = useState(me?.handle ?? "");
  const [handleStatus, setHandleStatus] = useState<HandleStatus>({ state: "idle" });

  const [walletName, setWalletName] = useState(DEFAULT_WALLET_NAME);
  const [openingBalance, setOpeningBalance] = useState(0);

  const [payday, setPayday] = useState<string>("");
  const [incomeEstimate, setIncomeEstimate] = useState<string>("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const trimmed = handleInput.trim();
    if (!trimmed) return;

    const validation = validateHandle(trimmed);
    if (!validation.ok) return;

    const handle = validation.handle;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setHandleStatus({ state: "checking" });
      void apiFetch<{ handle: string; available: boolean }>(
        `/api/handles/${encodeURIComponent(handle)}`,
        getIdToken,
      )
        .then((res) => {
          if (cancelled) return;
          setHandleStatus(
            res.available
              ? { state: "available", handle: res.handle }
              : { state: "taken", handle: res.handle },
          );
        })
        .catch(() => {
          if (!cancelled) setHandleStatus({ state: "idle" });
        });
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleInput, getIdToken]);

  function onHandleChange(raw: string): void {
    setHandleInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setHandleStatus({ state: "idle" });
      return;
    }
    const validation = validateHandle(trimmed);
    if (!validation.ok) {
      setHandleStatus({ state: "invalid", message: validation.message });
      return;
    }
    setHandleStatus({ state: "checking" });
  }

  function handleNextStep1(skipHandle: boolean): void {
    setError(null);
    if (displayName.trim().length < 2) {
      setError(ID_TEXT.onboarding.displayNameError);
      return;
    }
    if (skipHandle) {
      setHandleInput("");
      setHandleStatus({ state: "idle" });
      setStep(2);
      return;
    }
    if (handleInput.trim().length > 0) {
      const validation = validateHandle(handleInput);
      if (!validation.ok) {
        setError(validation.message);
        return;
      }
      if (handleStatus.state === "taken") {
        setError(ID_TEXT.onboarding.handleTaken(handleStatus.handle));
        return;
      }
    }
    setStep(2);
  }

  function handleNextStep2(): void {
    setError(null);
    if (walletName.trim().length < 1) {
      setError("Nama dompet wajib diisi.");
      return;
    }
    setStep(3);
  }

  async function handleFinish(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const trimmedHandle = handleInput.trim();
      if (trimmedHandle.length > 0) {
        await apiFetch<{ user: MeResponse }>("/api/me/handle", getIdToken, {
          method: "PUT",
          body: JSON.stringify({ handle: trimmedHandle }),
        });
      }

      const parsedPayday = payday ? Number.parseInt(payday, 10) : null;
      const parsedIncomeRaw = incomeEstimate.replace(/\D/g, "");
      const parsedIncome = parsedIncomeRaw ? Number.parseInt(parsedIncomeRaw, 10) : null;

      await apiFetch<{ user: MeResponse }>("/api/me", getIdToken, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim(),
          payday:
            parsedPayday !== null && parsedPayday >= 1 && parsedPayday <= 31 ? parsedPayday : null,
          settings: {
            monthlyIncomeEstimate:
              parsedIncome !== null &&
              Number.isSafeInteger(parsedIncome) &&
              parsedIncome <= MAX_TRANSACTION_AMOUNT
                ? parsedIncome
                : null,
          },
          initialWallet: {
            name: walletName.trim(),
            openingBalance,
          },
          completeOnboarding: true,
        }),
      });

      await refreshMe();
      void navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan pengaturan awal.");
    } finally {
      setSubmitting(false);
    }
  }

  const title =
    step === 1
      ? ID_TEXT.onboarding.step1Title
      : step === 2
        ? ID_TEXT.onboarding.step2Title
        : ID_TEXT.onboarding.step3Title;

  const subtitle =
    step === 1
      ? ID_TEXT.onboarding.step1Subtitle
      : step === 2
        ? ID_TEXT.onboarding.step2Subtitle
        : ID_TEXT.onboarding.step3Subtitle;

  return (
    <AuthLayout title={title} subtitle={subtitle}>
      <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--brand)", fontWeight: 600 }}>
        {ID_TEXT.onboarding.stepIndicator(step, 3)}
      </p>

      {error ? <StatusNotice tone="danger" message={error} /> : null}

      {step === 1 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <Input
            label={ID_TEXT.onboarding.displayNameLabel}
            placeholder={ID_TEXT.onboarding.displayNamePlaceholder}
            value={displayName}
            maxLength={40}
            onChange={(e) => {
              setDisplayName(e.target.value);
            }}
          />

          <Input
            label={ID_TEXT.onboarding.handleLabel}
            placeholder={ID_TEXT.onboarding.handlePlaceholder}
            value={handleInput}
            maxLength={21}
            onChange={(e) => {
              onHandleChange(e.target.value);
            }}
            helperText={
              handleStatus.state === "checking"
                ? ID_TEXT.onboarding.handleChecking
                : handleStatus.state === "available"
                  ? ID_TEXT.onboarding.handleAvailable(handleStatus.handle)
                  : ID_TEXT.onboarding.handleHelper
            }
            errorText={
              handleStatus.state === "invalid"
                ? handleStatus.message
                : handleStatus.state === "taken"
                  ? ID_TEXT.onboarding.handleTaken(handleStatus.handle)
                  : undefined
            }
          />

          <div style={{ display: "flex", gap: "8px" }}>
            <Button
              variant="secondary"
              onClick={() => {
                handleNextStep1(true);
              }}
            >
              {ID_TEXT.common.skip}
            </Button>
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                handleNextStep1(false);
              }}
            >
              {ID_TEXT.common.next}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <Input
            label={ID_TEXT.onboarding.walletNameLabel}
            placeholder={ID_TEXT.onboarding.walletNamePlaceholder}
            value={walletName}
            maxLength={40}
            onChange={(e) => {
              setWalletName(e.target.value);
            }}
          />

          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.onboarding.openingBalanceLabel}
            </span>
            <div
              style={{
                padding: "10px 12px",
                backgroundColor: "var(--surface-2)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                display: "flex",
                justifyContent: "flex-end",
              }}
            >
              <MoneyText amount={openingBalance} size="hero" />
            </div>
          </div>

          <NumericKeypad value={openingBalance} onChange={setOpeningBalance} />

          <div style={{ display: "flex", gap: "8px" }}>
            <Button
              variant="secondary"
              onClick={() => {
                setStep(1);
              }}
            >
              {ID_TEXT.common.back}
            </Button>
            <Button variant="primary" fullWidth onClick={handleNextStep2}>
              {ID_TEXT.common.next}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <form
          onSubmit={(e) => {
            void handleFinish(e);
          }}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <label htmlFor="payday-select" style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
              {ID_TEXT.onboarding.paydayLabel}
            </label>
            <select
              id="payday-select"
              value={payday}
              onChange={(e) => {
                setPayday(e.target.value);
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "10px 12px",
                fontSize: "var(--text-base)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                border: "1px solid var(--border-strong)",
                borderRadius: "var(--radius)",
              }}
            >
              <option value="">{ID_TEXT.onboarding.paydayFlexible}</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                <option key={day} value={String(day)}>
                  {ID_TEXT.onboarding.paydayDay(day)}
                </option>
              ))}
            </select>
          </div>

          <Input
            label={ID_TEXT.onboarding.monthlyIncomeLabel}
            inputMode="numeric"
            placeholder="Contoh: 7000000"
            value={incomeEstimate}
            onChange={(e) => {
              setIncomeEstimate(e.target.value.replace(/\D/g, ""));
            }}
          />

          <div style={{ display: "flex", gap: "8px" }}>
            <Button
              variant="secondary"
              onClick={() => {
                setStep(2);
              }}
            >
              {ID_TEXT.common.back}
            </Button>
            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? ID_TEXT.common.loading : ID_TEXT.common.finish}
            </Button>
          </div>
        </form>
      ) : null}
    </AuthLayout>
  );
}
