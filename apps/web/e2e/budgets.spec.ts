import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M7 Bagi Dana e2e (Largest Remainder, Templates, Threshold Toast, Payday)", () => {
  test("validates 100% allocation, checks Rp7.000.000 33.5/33.5/33 split, saves & triggers calm 80% toast", async ({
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
    const email = `nanda.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    // 1. Register + Onboard
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Nanda");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByLabel("Nama dompet").fill("BCA");
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByLabel("Tanggal gajian tiap bulan").selectOption("25");
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Nanda" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // 2. Navigate to Bagi Dana (/anggaran)
    await page.getByRole("link", { name: "Atur bagi dana" }).click();
    await expect(page).toHaveURL(/\/anggaran/, { timeout: 10_000 });

    await page.getByLabel("Nominal total dana (Rp)").fill("7000000");

    // Set 33.5 / 33.5 / 33 via number inputs
    await page.getByLabel("Angka persen Kebutuhan").fill("33.5");
    await page.getByLabel("Angka persen Keinginan").fill("33.5");
    await page.getByLabel("Angka persen Tabungan").fill("30");

    // Should disable Save and indicate mismatch when < 100%
    const saveBtn = page.getByRole("button", { name: "Simpan pembagian" });
    await expect(saveBtn).toBeDisabled();
    await expect(page.getByText(/Total persentase harus tepat 100%/)).toBeVisible();

    // Fix Tabungan to 33 -> total 100%
    await page.getByLabel("Angka persen Tabungan").fill("33");
    await expect(page.getByText("Teralokasi 100%")).toBeVisible();
    await expect(saveBtn).toBeEnabled();

    // Assert exact largest-remainder amounts (Rp2.345.000, Rp2.345.000, Rp2.310.000)
    await expect(page.getByText("Rp2.345.000", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Rp2.310.000", { exact: true })).toBeVisible();

    await saveBtn.click();
    await expect(page.getByText("Pembagian dana tersimpan.")).toBeVisible();
    await expect(page.getByText("Tersimpan", { exact: true })).toBeVisible({ timeout: 15_000 });

    // 3. Screenshot 375px light
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: resolve(screenshotsDir, "m7-budgets-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    // 4. Reload to verify sync persistence and record an expense pushing Kebutuhan >= 80%
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByText("Rp2.345.000").first()).toBeVisible({ timeout: 15_000 });

    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    // Use mobile NumericKeypad at 375px (desktop input hidden on <768px per M15 audit)
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "1", exact: true }).click();
    await dialog.getByRole("button", { name: "9", exact: true }).click();
    await dialog.getByRole("button", { name: "5", exact: true }).click();
    await dialog.getByRole("button", { name: "0", exact: true }).click();
    await dialog.getByRole("button", { name: "000", exact: true }).click(); // 1.950.000 / 2.345.000 = 83% -> toast!
    await expect(dialog.getByText("Rp1.950.000")).toBeVisible();
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });

    await expect(page.getByText(/Jatah Kebutuhan sudah 83% \(sisa Rp395\.000\)/)).toBeVisible({
      timeout: 10_000,
    });

    // 5. Screenshot 1280px dark
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m7-budgets-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });
  });
});
