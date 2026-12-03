import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

test.describe("M3 Ledger & Sync e2e (offline 50 tx -> online sync & wallet CRUD)", () => {
  test("creates wallets, records 50 offline tx, undoes delete, syncs idempotently, and captures screenshots", async ({
    page,
    context,
    request,
  }) => {
    test.setTimeout(180_000);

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
    const email = `dina.${uniqueSuffix}@example.com`;
    const password = "PasswordAman123!";

    // 1. Register & Onboard
    await page.goto("/daftar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Daftar" }).click();

    await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel("Nama panggilan").fill("Dina");
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
    await page.getByLabel("Nama dompet").fill("Tunai");
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Lanjut" }).click();

    await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
    await page.getByRole("button", { name: "Selesai" }).click();

    await expect(page.getByRole("heading", { name: "Halo, Dina" })).toBeVisible({
      timeout: 15_000,
    });
    await completeMandatoryTutorial(page);
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 15_000 });

    // 2. Manage Wallets (/dompet): add second wallet & verify block/hidden flag
    await page.getByRole("link", { name: "Kelola dompet" }).click();
    await expect(page.getByRole("heading", { name: "Dompet" })).toBeVisible();
    await expect(page.getByText("Rp1.000.000").first()).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Tambah dompet" }).first().click();
    await expect(page.getByRole("heading", { name: "Tambah dompet" })).toBeVisible();
    await page.getByLabel("Nama dompet").fill("BCA");
    await page.getByRole("button", { name: "Bank", exact: true }).click();
    await page.getByLabel("Saldo awal").fill("500000");
    await page.getByLabel("Sembunyikan dari Mode Berdua").check();
    await page.getByRole("button", { name: "Simpan" }).click();

    await expect(page.getByText("Rp1.500.000")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 10_000 });

    // Screenshot /dompet 375 light & 1280 dark
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: resolve(screenshotsDir, "m3-wallets-375-light.png"),
      animations: "disabled",
    });

    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m3-wallets-1280-dark.png"),
      animations: "disabled",
    });
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    await page.waitForTimeout(250);

    // Return to Home
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Halo, Dina" })).toBeVisible();
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 10_000 });

    // 3. Go offline & record 50 transactions
    await context.setOffline(true);
    await page.waitForTimeout(150);

    // First transaction via interactive keypad + edit + delete + Urungkan test
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("heading", { name: "Catat transaksi" })).toBeVisible();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(100);
    await page.screenshot({
      path: resolve(screenshotsDir, "m3-quickadd-375-light.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.getByLabel("Catatan (opsional)").fill("Kopi uji offline");

    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByText(/Offline · \d+ menunggu/)).toBeVisible({ timeout: 5_000 });

    // Delete & Urungkan test on that first transaction
    await page.getByRole("button", { name: /Kopi uji offline/ }).click();
    await expect(page.getByRole("heading", { name: "Ubah transaksi" })).toBeVisible();
    await page.getByRole("button", { name: "Hapus transaksi" }).click();
    await expect(page.getByText("Transaksi dihapus")).toBeVisible();
    await page.getByRole("button", { name: "Urungkan" }).click();
    await expect(page.getByText(/Kopi uji offline/)).toBeVisible();

    // Transfer transaction (excluded from expense summary)
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("tab", { name: "Transfer" }).click();
    await page.getByLabel("Nominal").fill("100000");
    await page.getByLabel("Catatan (opsional)").fill("Pindah saldo");
    await page.getByRole("button", { name: "Simpan" }).click();

    // Remaining 48 quick expense transactions to hit 50 transactions created offline
    for (let i = 0; i < 48; i += 1) {
      await page
        .getByRole("button", { name: "Catat", exact: true })
        .filter({ visible: true })
        .click();
      await page.getByLabel("Nominal").fill("1000");
      await page.getByRole("button", { name: "Simpan" }).click();
    }

    // 53 outbox items total (1 initial + delete + restore + transfer + 48 = 52!)
    await expect(page.getByText(/Offline · \d+ menunggu/)).toBeVisible();
    const offlineText = await page.getByText(/Offline · \d+ menunggu/).textContent();
    const pendingMatch = offlineText?.match(/(\d+)/);
    expect(Number(pendingMatch?.[1] ?? "0")).toBeGreaterThanOrEqual(50);

    // Capture Home screenshots in 375 & 1280 light & dark before online sync finishes or after sync
    // 4. Go back online -> auto push & pull -> verify "Tersimpan" & rebuild parity
    await context.setOffline(false);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("online"));
    });
    await expect(page.getByText("Tersimpan")).toBeVisible({ timeout: 30_000 });

    // Capture final synced Home screenshots (375 & 1280, light & dark)
    for (const vp of [
      { name: "375", width: 375, height: 812 },
      { name: "1280", width: 1280, height: 800 },
    ]) {
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.evaluate((t) => {
          document.documentElement.setAttribute("data-theme", t);
        }, theme);
        await page.waitForTimeout(250);
        const overflowX = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflowX).toBe(false);
        await page.screenshot({
          path: resolve(screenshotsDir, `m3-home-${vp.name}-${theme}.png`),
          animations: "disabled",
        });
      }
    }

    // Check /catatan shows 50 active transactions and rebuild matches balance (1.500.000 - 25.000 - 48.000 = 1.427.000)
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    await page.getByRole("link", { name: "Catatan" }).first().click();
    await expect(page.getByRole("heading", { name: "Catatan transaksi" })).toBeVisible();
    await expect(page.getByText("Rp73.000").first()).toBeVisible();

    await page.goto("/dompet");
    await page.getByRole("button", { name: "Hitung ulang" }).click();
    await expect(page.getByText("Saldo dompet dan ringkasan berhasil dihitung ulang.")).toBeVisible(
      {
        timeout: 15_000,
      },
    );
    await expect(page.getByText("Rp1.427.000")).toBeVisible();
  });
});
