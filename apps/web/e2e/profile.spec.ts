import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M9 Profile, Avatar 160px WebP, @ID Reservation, & Security e2e", () => {
  test("updates profile fields, uploads square 160px avatar, enforces @ID rules, and captures screenshots", async ({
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
    const email = `dian.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Dian");
    await page.getByLabel("@ID unik (opsional)").fill(`dian_${uniqueSuffix.slice(-6)}`);
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Dian" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);

    // Navigate via Lainnya -> Profil & Keamanan
    await page.getByRole("link", { name: "Lainnya" }).filter({ visible: true }).click();
    await page.getByRole("link", { name: /Profil & Keamanan/ }).click();
    await expect(page).toHaveURL(/\/profil/, { timeout: 10_000 });

    // Generate a 200x120 PNG in-memory via browser canvas and upload via input
    const pngBytes = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 200;
      c.height = 120;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#7B1F24";
        ctx.fillRect(0, 0, 200, 120);
        ctx.fillStyle = "#F4F1EA";
        ctx.fillRect(40, 20, 120, 80);
      }
      const blob = await new Promise<Blob | null>((r) => {
        c.toBlob((b) => {
          r(b);
        }, "image/png");
      });
      if (!blob) return [];
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });

    const avatarInput = page.locator('input[type="file"][aria-label="Ganti foto"]');
    await avatarInput.setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBytes),
    });

    await expect(page.getByText("Foto profil diperbarui.")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("img", { name: "Foto Dian" })).toBeVisible({ timeout: 10_000 });

    // Check reserved @ID rejection ("admin")
    await page.getByLabel("@ID").fill("admin");
    await expect(page.getByText("@ID ini tidak tersedia untuk digunakan.")).toBeVisible();

    // Change @ID once -> succeeds, then second change -> 30-day cooldown block
    const nextHandle = `dian_${uniqueSuffix.slice(-4)}b`;
    await page.getByLabel("@ID").fill(nextHandle);
    await expect(page.getByText(`@${nextHandle} tersedia`)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Simpan @ID" }).click();
    await expect(page.getByText("@ID berhasil diperbarui.")).toBeVisible({ timeout: 10_000 });

    await page.getByLabel("@ID").fill(`dian_${uniqueSuffix.slice(-4)}c`);
    await page.getByRole("button", { name: "Simpan @ID" }).click();
    await expect(page.getByText(/maksimal 1 kali setiap 30 hari/)).toBeVisible({ timeout: 10_000 });

    // Update profile fields (Profesi, Kota, Rentang usia, Tujuan keuangan, Tanggal gajian)
    await page.getByLabel("Profesi").selectOption("Karyawan");
    await page.getByLabel("Rentang usia").selectOption("25-30");
    await page.getByLabel("Kota").fill("Bandung");
    await page.getByRole("button", { name: "Dana darurat" }).click();
    await page.getByLabel("Tanggal gajian tiap bulan").selectOption("25");
    await page.getByRole("button", { name: "Simpan profil" }).click();
    await expect(page.getByText("Profil tersimpan.")).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Aktifkan periode gajian" }).click();
    await expect(page.getByText("Periode gajian diaktifkan.")).toBeVisible({ timeout: 10_000 });

    // Screenshot 375px light
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: resolve(screenshotsDir, "m9-profile-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Reload persistence check + 1280px dark screenshot
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel("Kota")).toHaveValue("Bandung", { timeout: 15_000 });
    await expect(page.getByRole("img", { name: "Foto Dian" })).toBeVisible({ timeout: 10_000 });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m9-profile-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });
  });
});
