import { expect, type Page } from "@playwright/test";

/**
 * Walks through the mandatory 9-step onboarding spotlight tutorial cleanly via the real UI
 * (used by earlier milestone E2E specs after registering/onboarding a fresh user).
 */
export async function completeMandatoryTutorial(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/1\/9/)).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 8; i += 1) {
    await dialog.getByRole("button", { name: "Lanjut", exact: true }).click();
  }
  await dialog.getByRole("button", { name: "Selesai", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
}
