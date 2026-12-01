import { FirebaseError } from "firebase/app";
import { ID_TEXT } from "../../i18n/id.js";

export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) {
    return "***";
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const first = local[0] ?? "*";
  return `${first}***@${domain}`;
}

export interface PasswordStrength {
  level: "weak" | "medium" | "strong";
  label: string;
  color: string;
  percent: number;
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (password.length < 8) {
    return {
      level: "weak",
      label: ID_TEXT.auth.strengthWeak,
      color: "var(--danger)",
      percent: 30,
    };
  }

  let score = 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;

  if (score >= 3) {
    return {
      level: "strong",
      label: ID_TEXT.auth.strengthStrong,
      color: "var(--income)",
      percent: 100,
    };
  }
  return {
    level: "medium",
    label: ID_TEXT.auth.strengthMedium,
    color: "var(--warn)",
    percent: 66,
  };
}

export function mapFirebaseAuthError(error: unknown): string {
  if (!(error instanceof FirebaseError)) {
    return error instanceof Error ? error.message : "Terjadi kesalahan saat masuk.";
  }

  switch (error.code) {
    case "auth/invalid-email":
      return ID_TEXT.auth.invalidEmail;
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email atau password belum sesuai.";
    case "auth/email-already-in-use":
      return "Email ini sudah terdaftar. Silakan masuk saja.";
    case "auth/weak-password":
      return ID_TEXT.auth.passwordTooShort;
    case "auth/too-many-requests":
      return "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.";
    case "auth/popup-closed-by-user":
      return "Proses masuk dibatalkan.";
    case "auth/network-request-failed":
      return "Koneksi internet terganggu. Coba lagi saat terhubung.";
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return ID_TEXT.auth.actionInvalidCode;
    case "auth/account-exists-with-different-credential":
      return ID_TEXT.auth.linkAccountNotice;
    default:
      return "Gagal memproses akun. Coba beberapa saat lagi.";
  }
}
