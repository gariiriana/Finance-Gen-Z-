import { FirebaseError } from "firebase/app";
import { sendPasswordResetEmail } from "firebase/auth";
import { useEffect, useState, type SyntheticEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Button, Input, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { auth } from "../../lib/firebase.js";
import { AuthLayout } from "./AuthLayout.js";
import { maskEmail } from "./authErrors.js";
import { getResetLimitState, recordResetAttempt } from "./resetCooldown.js";

export function ForgotPasswordPage() {
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [limitState, setLimitState] = useState(() => getResetLimitState());

  useEffect(() => {
    if (limitState.cooldownRemainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setLimitState(getResetLimitState());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [limitState.cooldownRemainingSec]);

  async function sendReset(): Promise<void> {
    setError(null);
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      setError(ID_TEXT.auth.invalidEmail);
      return;
    }

    const currentLimit = getResetLimitState();
    setLimitState(currentLimit);
    if (currentLimit.remainingInHour <= 0) {
      setError(ID_TEXT.auth.resetLimitReached);
      return;
    }
    if (!currentLimit.canSend) {
      return;
    }

    setSubmitting(true);
    try {
      auth.languageCode = "id";
      await sendPasswordResetEmail(auth, trimmed, {
        url: `${window.location.origin}/masuk`,
        handleCodeInApp: false,
      });
    } catch (err) {
      // Enumeration protection (PRD F1): treat user-not-found identically to success
      if (!(err instanceof FirebaseError && err.code === "auth/user-not-found")) {
        if (err instanceof FirebaseError && err.code === "auth/invalid-email") {
          setError(ID_TEXT.auth.invalidEmail);
          setSubmitting(false);
          return;
        }
        if (err instanceof FirebaseError && err.code === "auth/too-many-requests") {
          setError(ID_TEXT.auth.resetLimitReached);
          setSubmitting(false);
          return;
        }
      }
    }

    recordResetAttempt();
    setLimitState(getResetLimitState());
    setSentTo(maskEmail(trimmed));
    setSubmitting(false);
  }

  function handleSubmit(e: SyntheticEvent<HTMLFormElement>): void {
    e.preventDefault();
    void sendReset();
  }

  return (
    <AuthLayout title={ID_TEXT.auth.forgotTitle} subtitle={ID_TEXT.auth.forgotSubtitle}>
      {error ? <StatusNotice tone="danger" message={error} /> : null}
      {sentTo ? (
        <StatusNotice tone="neutral" message={ID_TEXT.auth.resetSentMessage(sentTo)} />
      ) : null}

      <form
        onSubmit={handleSubmit}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        <Input
          label={ID_TEXT.auth.emailLabel}
          type="email"
          placeholder={ID_TEXT.auth.emailPlaceholder}
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
          }}
        />

        {!sentTo ? (
          <Button type="submit" variant="primary" fullWidth disabled={submitting}>
            {submitting ? ID_TEXT.common.loading : ID_TEXT.auth.sendResetButton}
          </Button>
        ) : (
          <Button
            type="submit"
            variant="secondary"
            fullWidth
            disabled={submitting || !limitState.canSend}
          >
            {limitState.cooldownRemainingSec > 0
              ? ID_TEXT.auth.resendCountdown(limitState.cooldownRemainingSec)
              : limitState.remainingInHour <= 0
                ? ID_TEXT.auth.resetLimitReached
                : ID_TEXT.auth.resendResetButton}
          </Button>
        )}
      </form>

      <p style={{ margin: 0, fontSize: "var(--text-sm)", textAlign: "center" }}>
        <Link to="/masuk" style={{ color: "var(--brand)", fontWeight: 600 }}>
          {ID_TEXT.auth.loginLink}
        </Link>
      </p>
    </AuthLayout>
  );
}
