import { useState, type SyntheticEvent } from "react";
import { Link } from "react-router";
import { Button, Input, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { AuthLayout } from "./AuthLayout.js";
import { useAuth } from "./AuthProvider.js";
import { PasswordField } from "./PasswordField.js";
import { mapFirebaseAuthError } from "./authErrors.js";

const ENABLE_APPLE = import.meta.env.VITE_ENABLE_APPLE_SIGNIN === "true";

export function LoginPage() {
  const { signInEmail, signInGoogle, signInApple, pendingCredential, pendingEmail } = useAuth();
  const [email, setEmail] = useState(pendingEmail ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    if (!email.includes("@")) {
      setError(ID_TEXT.auth.invalidEmail);
      return;
    }
    if (password.length < 1) {
      setError(ID_TEXT.auth.passwordTooShort);
      return;
    }

    setSubmitting(true);
    try {
      await signInEmail(email, password);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogle(): Promise<void> {
    setError(null);
    setSubmitting(true);
    try {
      await signInGoogle();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApple(): Promise<void> {
    setError(null);
    setSubmitting(true);
    try {
      await signInApple();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const forgotUrl = email.trim()
    ? `/lupa-password?email=${encodeURIComponent(email.trim())}`
    : "/lupa-password";

  return (
    <AuthLayout title={ID_TEXT.auth.loginTitle} subtitle={ID_TEXT.auth.loginSubtitle}>
      {pendingCredential ? (
        <StatusNotice tone="warn" message={ID_TEXT.auth.linkAccountNotice} />
      ) : null}

      {error ? <StatusNotice tone="danger" message={error} /> : null}

      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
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

        <PasswordField
          label={ID_TEXT.auth.passwordLabel}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Link
            to={forgotUrl}
            style={{
              fontSize: "var(--text-sm)",
              color: "var(--brand)",
              fontWeight: 600,
              textDecoration: "none",
              padding: "6px 0",
            }}
          >
            {ID_TEXT.auth.forgotLink}
          </Link>
        </div>

        <Button type="submit" variant="primary" fullWidth disabled={submitting}>
          {submitting ? ID_TEXT.common.loading : ID_TEXT.auth.loginButton}
        </Button>
      </form>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          color: "var(--text-3)",
          fontSize: "var(--text-xs)",
        }}
      >
        <span style={{ flex: 1, height: "1px", backgroundColor: "var(--border)" }} />
        <span>{ID_TEXT.auth.orDivider}</span>
        <span style={{ flex: 1, height: "1px", backgroundColor: "var(--border)" }} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <Button
          variant="secondary"
          fullWidth
          disabled={submitting}
          onClick={() => {
            void handleGoogle();
          }}
        >
          {ID_TEXT.auth.googleButton}
        </Button>

        {ENABLE_APPLE ? (
          <Button
            variant="secondary"
            fullWidth
            disabled={submitting}
            onClick={() => {
              void handleApple();
            }}
          >
            {ID_TEXT.auth.appleButton}
          </Button>
        ) : null}
      </div>

      <p
        style={{
          margin: 0,
          fontSize: "var(--text-sm)",
          color: "var(--text-2)",
          textAlign: "center",
        }}
      >
        {ID_TEXT.auth.noAccountPrompt}{" "}
        <Link to="/daftar" style={{ color: "var(--brand)", fontWeight: 600 }}>
          {ID_TEXT.auth.registerLink}
        </Link>
      </p>
    </AuthLayout>
  );
}
