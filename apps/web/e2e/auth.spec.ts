import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

interface EmulatorOobResponse {
  oobCodes?: Array<{
    email?: string;
    requestType?: string;
    oobCode?: string;
    oobLink?: string;
  }>;
}

test.describe("M2 Auth & Bootstrap e2e (Auth Emulator + D1)", () => {
  test("captures /masuk screenshots at 375px and 1280px in light and dark themes", async ({
    page,
  }) => {
    for (const vp of [
      { name: "375", width: 375, height: 812 },
      { name: "1280", width: 1280, height: 800 },
    ]) {
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto("/masuk", { waitUntil: "networkidle" });
        await page.evaluate((t) => {
          document.documentElement.setAttribute("data-theme", t);
        }, theme);
        await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();

        const overflowX = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflowX).toBe(false);

        await page.screenshot({
          path: resolve(screenshotsDir, `m2-login-${vp.name}-${theme}.png`),
        });
      }
    }
  });

  test("registers, completes 3-step onboarding, clears Dexie on logout, and completes forgot-password reset flow", async ({
    page,
    request,
  }) => {
    const uniqueSuffix = String(Date.now());
    const email = `nadia.${uniqueSuffix}@example.com`;
    const initialPassword = "PasswordAwal123!";
    const newPassword = "PasswordBaru456!";
    const handle = `nadia${uniqueSuffix.slice(-6)}`;

    // Ensure Wrangler API and Firebase Auth Emulator have finished booting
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

    // 1. Register
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(initialPassword);
    await page.getByRole("button", { name: "Daftar" }).click();

    // 2. Onboarding 3 steps
    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Nadia");
    await page.getByLabel("@ID unik (opsional)").fill(handle);
    await expect(page.getByText(`@${handle} tersedia.`)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByLabel("Nama dompet").fill("BCA Utama");
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await expect(page.getByText("Rp5.000.000")).toBeVisible();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByLabel("Tanggal gajian tiap bulan").selectOption("25");
    await page.getByLabel("Perkiraan pemasukan bulanan (opsional)").fill("7000000");
    await page.getByRole("button", { name: "Selesai" }).click();

    // 3. Reached Home
    await expect(page.getByRole("heading", { name: "Halo, Nadia" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText(`@${handle}`)).toBeVisible();

    // Seed an entry in Dexie to verify logout deletes Dexie completely
    await page.evaluate(async () => {
      await new Promise<void>((resolveReq, rejectReq) => {
        const req = indexedDB.open("fgzm-local");
        req.onsuccess = () => {
          req.result.close();
          resolveReq();
        };
        req.onerror = () => {
          rejectReq(new Error("Failed to open Dexie"));
        };
      });
    });

    // 4. Logout from Lainnya deletes Dexie & redirects to /masuk
    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Keluar akun" }).click();
    await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();

    const dbExistsAfterLogout = await page.evaluate(async () => {
      const dbs = await indexedDB.databases();
      return dbs.some((d) => d.name === "fgzm-local");
    });
    expect(dbExistsAfterLogout).toBe(false);

    // 5. Forgot password flow via /lupa-password -> Emulator OOB -> /auth/aksi -> Login with new password
    await page.getByLabel("Email").fill(email);
    await page.getByRole("link", { name: "Lupa password?" }).click();
    await expect(page.getByRole("heading", { name: "Atur ulang password" })).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue(email);

    await page.getByRole("button", { name: "Kirim link reset" }).click();
    await expect(
      page.getByText(
        `Kalau email ini terdaftar, link reset sudah kami kirim ke n***@example.com. Cek kotak masuk, dan folder Spam/Promosi kalau belum ada.`,
      ),
    ).toBeVisible({ timeout: 10_000 });

    // Fetch real OOB reset code from Firebase Auth Emulator
    const oobRes = await request.get(
      "http://127.0.0.1:9099/emulator/v1/projects/finance-gen-z/oobCodes",
    );
    expect(oobRes.ok()).toBe(true);
    const oobData = (await oobRes.json()) as EmulatorOobResponse;
    const latestReset = [...(oobData.oobCodes ?? [])]
      .reverse()
      .find((entry) => entry.email === email && entry.requestType === "PASSWORD_RESET");
    expect(latestReset?.oobCode).toBeTruthy();

    await page.goto(
      `/auth/aksi?mode=resetPassword&oobCode=${encodeURIComponent(latestReset?.oobCode ?? "")}`,
    );
    await expect(page.getByRole("heading", { name: "Buat password baru" })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByLabel("Password baru", { exact: true }).fill(newPassword);
    await page.getByRole("button", { name: "Simpan" }).click();

    await expect(page.getByText("Password berhasil diganti.")).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Masuk", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(newPassword);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Halo, Nadia" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator("[data-tutorial-step]")).toHaveCount(0);
  });
});
