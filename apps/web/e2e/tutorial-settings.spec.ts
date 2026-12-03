import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");
const distDir = resolve(import.meta.dirname, "../dist");

test.describe("M13 Tutorial Wajib, Pengaturan (F15), Hapus Akun, & PWA (F16)", () => {
  test("walks 9-step spotlight tour at 375px & 1280px, persists completion, configures settings, deletes account, and verifies PWA build artifacts", async ({
    page,
    request,
  }) => {
    test.setTimeout(150_000);

    // Verify PWA build outputs exist with offline app-shell & API NetworkOnly rule
    const manifestPath = resolve(distDir, "manifest.webmanifest");
    const swPath = resolve(distDir, "sw.js");
    expect(existsSync(manifestPath)).toBe(true);
    expect(existsSync(swPath)).toBe(true);
    const manifestJson = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name: string;
      icons: Array<{ sizes: string; purpose?: string }>;
    };
    expect(manifestJson.name).toBe("Finance Gen Z&M");
    expect(manifestJson.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifestJson.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(
      true,
    );
    const swText = readFileSync(swPath, "utf8");
    expect(swText).toContain("NetworkOnly");

    await expect
      .poll(
        async () => {
          try {
            const [apiRes, emuRes] = await Promise.all([
              request.get("http://127.0.0.1:8787/api/health"),
              request.get("http://127.0.0.1:9099/"),
            ]);
            return apiRes.ok() && emuRes.ok();
          } catch {
            return false;
          }
        },
        { timeout: 30_000 },
      )
      .toBe(true);

    const suffix = String(Date.now()).slice(-6);
    const email = `tara.${suffix}@example.com`;
    const password = "PasswordAman123!";

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await page.getByLabel("Nama panggilan").fill("Tara");
    await page.getByRole("button", { name: "Lanjut" }).click();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();
    await page.getByRole("button", { name: "Selesai" }).click();

    // Step 1/9 launches automatically WITHOUT skip button
    const tourDialog = page.locator("[data-tutorial-step]");
    await expect(tourDialog).toBeVisible({ timeout: 15_000 });
    await expect(tourDialog).toHaveAttribute("data-tutorial-step", "1");
    await expect(tourDialog.getByRole("button", { name: /lewati|tutup/i })).toHaveCount(0);

    // Step 2: Total saldo spotlight
    await tourDialog.getByRole("button", { name: "Lanjut" }).click();
    await expect(tourDialog).toHaveAttribute("data-tutorial-step", "2");
    await expect(tourDialog).toHaveAttribute("data-tutorial-target", '[data-tour="total-balance"]');

    // Step 3: Tombol Catat (+) spotlight -> capture 375px light tutorial screenshot
    await tourDialog.getByRole("button", { name: "Lanjut" }).click();
    await expect(tourDialog).toHaveAttribute("data-tutorial-step", "3");
    await expect(tourDialog).toHaveAttribute("data-tutorial-target", '[data-tour="quick-add-btn"]');
    await expect(page.getByTestId("tutorial-spotlight-box")).toBeVisible();
    await page.waitForTimeout(220);
    await page.screenshot({
      path: resolve(screenshotsDir, "m13-tutorial-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Reload mid-tour verifies step 3/9 resumes cleanly!
    await page.reload();
    await expect(page.locator('[data-tutorial-step="3"]')).toBeVisible({ timeout: 15_000 });

    // Switch to 1280px dark and finish steps 4..9 while asserting every selector target
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Lanjut" }).click();
    await expect(page.locator('[data-tutorial-step="4"]')).toHaveAttribute(
      "data-tutorial-target",
      '[data-tour="voice-and-keypad-area"]',
    );

    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Lanjut" }).click();
    await expect(page.locator('[data-tutorial-step="5"]')).toHaveAttribute(
      "data-tutorial-target",
      '[data-tour="scan-receipt-btn"]',
    );

    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Lanjut" }).click();
    await expect(page.locator('[data-tutorial-step="6"]')).toHaveAttribute(
      "data-tutorial-target",
      '[data-tour="nav-records"]',
    );

    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Lanjut" }).click();
    await expect(page.locator('[data-tutorial-step="7"]')).toHaveAttribute(
      "data-tutorial-target",
      '[data-tour="nav-budgets"]',
    );

    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Lanjut" }).click();
    await expect(page.locator('[data-tutorial-step="8"]')).toHaveAttribute(
      "data-tutorial-target",
      '[data-tour="nav-more"]',
    );

    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Lanjut" }).click();
    await expect(page.locator('[data-tutorial-step="9"]')).toBeVisible();
    await page.getByRole("button", { name: "Pakai contoh" }).click();
    await expect(page.getByText(/dihapus otomatis setelah Selesai/)).toBeVisible();
    await page.locator("[data-tutorial-step]").getByRole("button", { name: "Selesai" }).click();
    await expect(page.locator("[data-tutorial-step]")).toHaveCount(0);

    // Reloading after completion MUST NOT re-open mandatory tutorial
    await page.reload();
    await expect(page.getByRole("heading", { name: "Halo, Tara" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator("[data-tutorial-step]")).toHaveCount(0);

    // Verify sample tutorial tx was cleaned up automatically (balance stays Rp500.000)
    await expect(page.getByText("Rp500.000", { exact: true }).first()).toBeVisible();

    // Open Pengaturan via Lainnya
    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("link", { name: /Pengaturan/ }).click();
    await expect(page).toHaveURL(/\/pengaturan/, { timeout: 10_000 });

    // Capture 1280px dark screenshot of Pengaturan
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByLabel("Tema tampilan").selectOption("dark");
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m13-settings-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Test "Hitung ulang saldo & rekap"
    await page.getByRole("button", { name: "Hitung ulang saldo & rekap" }).click();
    await expect(page.getByText(/berhasil dihitung ulang/)).toBeVisible({ timeout: 10_000 });

    // Delete account cleanly ("HAPUS")
    await page.getByRole("button", { name: "Hapus akun" }).click();
    await page.getByLabel('Ketik "HAPUS" untuk konfirmasi').fill("HAPUS");
    await page.getByRole("button", { name: "Ya, hapus akun selamanya" }).click();
    await expect(page).toHaveURL(/\/masuk/, { timeout: 15_000 });
  });
});
