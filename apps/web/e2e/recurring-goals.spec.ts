import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M8 Goals & Recurring e2e (Savings Goals, Deposit Link, Recurring Pause & Clamping)", () => {
  test("creates savings goal, deposits via QuickAddSheet, manages recurring schedule, and captures screenshots", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);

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

    const uniqueSuffix = String(Date.now());
    const email = `tara.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Tara");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByLabel("Nama dompet").fill("BCA");
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Tara" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // Open Anggaran -> Target tabungan tab
    await page.getByRole("link", { name: "Anggaran" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/anggaran/, { timeout: 10_000 });

    await page.getByRole("tab", { name: "Target" }).click();
    await page.getByRole("button", { name: "Tambah target" }).first().click();

    await page.getByLabel("Nama target").fill("Dana Darurat");
    await page.getByLabel("Nominal target (Rp)").fill("10000000");
    await page.getByLabel("Tenggat tanggal (opsional)").fill("2027-06-01");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await expect(page.getByText("Dana Darurat")).toBeVisible();
    await expect(page.getByText(/Terkumpul Rp0 dari Rp10\.000\.000 \(0%\)/)).toBeVisible();
    await expect(page.getByText(/Perlu Rp.* per bulan/)).toBeVisible();

    // Deposit Rp1.500.000 to Dana Darurat via QuickAddSheet
    await page.getByRole("button", { name: "Setor" }).click();
    await page.getByRole("dialog").getByLabel("Nominal", { exact: true }).fill("1500000");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await expect(page.getByText(/Terkumpul Rp1\.500\.000 dari Rp10\.000\.000 \(15%\)/)).toBeVisible(
      {
        timeout: 10_000,
      },
    );
    await expect(page.getByText(/Sisa Rp8\.500\.000/)).toBeVisible();

    // Screenshot 375px light Goals
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: resolve(screenshotsDir, "m8-goals-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Switch to Berulang tab and add a monthly day-31 schedule, then pause & verify sync
    await page.getByRole("tab", { name: "Berulang" }).click();
    await page.getByRole("button", { name: "Tambah berulang" }).first().click();
    await page.getByRole("dialog").getByLabel("Nominal", { exact: true }).fill("500000");
    await page.getByLabel("Setiap tanggal (1–31)").fill("31");
    await page.getByLabel("Catatan (opsional)").fill("Kos bulanan");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await expect(page.getByText("Kos bulanan")).toBeVisible();
    await expect(page.getByText(/Tiap tanggal 31/)).toBeVisible();

    // Pause schedule
    await page.getByRole("button", { name: "Jeda" }).click();
    await expect(page.getByText("Dijeda")).toBeVisible();
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // Screenshot 1280px dark Recurring
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m8-recurring-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });
  });
});
