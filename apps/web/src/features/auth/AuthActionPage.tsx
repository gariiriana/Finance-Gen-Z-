import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from "firebase/auth";
import { useEffect, useState, type SyntheticEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Button, Skeleton, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { auth } from "../../lib/firebase.js";
import { AuthLayout } from "./AuthLayout.js";
import { PasswordField } from "./PasswordField.js";
import { mapFirebaseAuthError } from "./authErrors.js";

type ActionState =
  | { status: "loading" }
  | { status: "reset_form"; email: string }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

const inflightActions = new Map<string, Promise<ActionState>>();

function executeAuthAction(mode: string, oobCode: string): Promise<ActionState> {
  const key = `${mode}:${oobCode}`;
  const existing = inflightActions.get(key);
  if (existing) return existing;

  const task = (async (): Promise<ActionState> => {
    try {
      if (mode === "resetPassword") {
        const email = await verifyPasswordResetCode(auth, oobCode);
        return { status: "reset_form", email };
      }
      if (mode === "verifyEmail") {
        await applyActionCode(auth, oobCode);
        return { status: "success", message: ID_TEXT.auth.actionVerifySuccess };
      }
      if (mode === "recoverEmail") {
        await checkActionCode(auth, oobCode);
        await applyActionCode(auth, oobCode);
        return { status: "success", message: ID_TEXT.auth.actionRecoverSuccess };
      }
      return { status: "error", message: ID_TEXT.auth.actionInvalidCode };
    } catch (err) {
      return { status: "error", message: mapFirebaseAuthError(err) };
    }
  })();

  inflightActions.set(key, task);
  return task;
}

export function AuthActionPage() {
  const [searchParams] = useSearchParams();
  const mode = searchParams.get("mode") ?? "";
  const oobCode = searchParams.get("oobCode") ?? "";

  const [state, setState] = useState<ActionState>(() =>
    oobCode ? { status: "loading" } : { status: "error", message: ID_TEXT.auth.actionInvalidCode },
  );
  const [newPassword, setNewPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!oobCode) {
      return;
    }

    let cancelled = false;
    void executeAuthAction(mode, oobCode).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, oobCode]);

  async function handleResetSubmit(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setFormError(null);
    if (newPassword.length < 8) {
      setFormError(ID_TEXT.auth.passwordTooShort);
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setState({ status: "success", message: ID_TEXT.auth.actionResetSuccess });
    } catch (err) {
      setState({ status: "error", message: mapFirebaseAuthError(err) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title={ID_TEXT.auth.actionResetTitle} subtitle={ID_TEXT.appName}>
      {state.status === "loading" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <p style={{ margin: 0, color: "var(--text-2)" }}>{ID_TEXT.auth.actionVerifying}</p>
          <Skeleton rows={2} />
        </div>
      ) : null}

      {state.status === "reset_form" ? (
        <form
          onSubmit={(e) => {
            void handleResetSubmit(e);
          }}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
            {state.email}
          </p>
          {formError ? <StatusNotice tone="danger" message={formError} /> : null}
          <PasswordField
            label={ID_TEXT.auth.newPasswordLabel}
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            showStrength
          />
          <Button type="submit" variant="primary" fullWidth disabled={submitting}>
            {submitting ? ID_TEXT.common.loading : ID_TEXT.common.save}
          </Button>
        </form>
      ) : null}

      {state.status === "success" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <StatusNotice tone="neutral" message={state.message} />
          <Link to="/masuk" style={{ textDecoration: "none" }}>
            <Button variant="primary" fullWidth>
              {ID_TEXT.auth.loginButton}
            </Button>
          </Link>
        </div>
      ) : null}

      {state.status === "error" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <StatusNotice tone="danger" message={state.message} />
          <Link to="/lupa-password" style={{ textDecoration: "none" }}>
            <Button variant="secondary" fullWidth>
              {ID_TEXT.auth.requestNewLink}
            </Button>
          </Link>
        </div>
      ) : null}
    </AuthLayout>
  );
}
