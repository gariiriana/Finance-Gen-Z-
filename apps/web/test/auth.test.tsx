import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FirebaseError } from "firebase/app";
import type * as firebaseAuthNamespace from "firebase/auth";
import * as firebaseAuth from "firebase/auth";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordPage } from "../src/features/auth/ForgotPasswordPage.js";
import { evaluatePasswordStrength, maskEmail } from "../src/features/auth/authErrors.js";
import { getResetLimitState, recordResetAttempt } from "../src/features/auth/resetCooldown.js";
import { ID_TEXT } from "../src/i18n/id.js";

vi.mock("../src/lib/firebase.js", () => ({
  app: {},
  auth: { languageCode: "id" },
}));

vi.mock("firebase/auth", async () => {
  const actual = await vi.importActual<typeof firebaseAuthNamespace>("firebase/auth");
  return {
    ...actual,
    sendPasswordResetEmail: vi.fn(),
  };
});

describe("Auth helpers and Forgot Password enumeration protection (PRD F1)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it("masks email addresses cleanly", () => {
    expect(maskEmail("nadia@gmail.com")).toBe("n***@gmail.com");
    expect(maskEmail("a@example.id")).toBe("a***@example.id");
  });

  it("evaluates password strength", () => {
    expect(evaluatePasswordStrength("short").level).toBe("weak");
    expect(evaluatePasswordStrength("abcdefgh").level).toBe("medium");
    expect(evaluatePasswordStrength("KuatSekali123!").level).toBe("strong");
  });

  it("enforces 60s cooldown and max 5 attempts per hour", () => {
    const t0 = 1_700_000_000_000;
    expect(getResetLimitState(t0).canSend).toBe(true);

    recordResetAttempt(t0);
    const after1 = getResetLimitState(t0 + 10_000);
    expect(after1.canSend).toBe(false);
    expect(after1.cooldownRemainingSec).toBe(50);
    expect(after1.remainingInHour).toBe(4);

    for (let i = 1; i < 5; i += 1) {
      recordResetAttempt(t0 + i * 70_000);
    }
    const after5 = getResetLimitState(t0 + 5 * 70_000);
    expect(after5.remainingInHour).toBe(0);
    expect(after5.canSend).toBe(false);
  });

  it("shows identical response whether email exists or throws user-not-found", async () => {
    const sendSpy = vi.mocked(firebaseAuth.sendPasswordResetEmail);
    sendSpy.mockResolvedValueOnce(undefined);

    const { unmount } = render(
      <MemoryRouter initialEntries={["/lupa-password?email=nadia@gmail.com"]}>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: ID_TEXT.auth.sendResetButton }));
    const expectedText = ID_TEXT.auth.resetSentMessage("n***@gmail.com");

    await waitFor(() => {
      expect(screen.getByText(expectedText)).toBeInTheDocument();
    });
    unmount();

    window.localStorage.clear();
    sendSpy.mockRejectedValueOnce(new FirebaseError("auth/user-not-found", "User not found"));

    render(
      <MemoryRouter initialEntries={["/lupa-password?email=nadia@gmail.com"]}>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: ID_TEXT.auth.sendResetButton }));
    await waitFor(() => {
      expect(screen.getByText(expectedText)).toBeInTheDocument();
    });
  });
});
