import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { completeMandatoryTutorial } from "./helpers.js";

const screenshotsDir = resolve(import.meta.dirname, "../../../docs/progress/screenshots");

interface EmulatorOobResponse {
  oobCodes?: Array<{
    email?: string;
    requestType?: string;
    oobCode?: string;
  }>;
}

async function registerAndOnboard(params: {
  page: Page;
  email: string;
  password: string;
  name: string;
  handle: string;
  walletName: string;
  initialMillions: string;
}): Promise<void> {
  const { page, email, password, name, handle, walletName, initialMillions } = params;

  await page.goto("/daftar");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Daftar", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });

  await expect(page.getByRole("heading", { name: "Kenalan dulu" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByLabel("Nama panggilan").fill(name);
  await page.getByLabel("@ID unik (opsional)").fill(handle);
  await expect(page.getByText(`@${handle} tersedia.`)).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Lanjut" }).click();

  await expect(page.getByRole("heading", { name: "Dompet pertama" })).toBeVisible();
  await page.getByLabel("Nama dompet").fill(walletName);
  for (const ch of initialMillions) {
    await page.getByRole("button", { name: ch, exact: true }).click();
  }
  await page.getByRole("button", { name: "000", exact: true }).click();
  await page.getByRole("button", { name: "000", exact: true }).click();
  await page.getByRole("button", { name: "Lanjut" }).click();

  await expect(page.getByRole("heading", { name: "Tanggal gajian" })).toBeVisible();
  await page.getByRole("button", { name: "Selesai" }).click();

  await expect(page.getByRole("heading", { name: `Halo, ${name}` })).toBeVisible({
    timeout: 15_000,
  });
  await completeMandatoryTutorial(page);
}

async function verifyEmailViaEmulator(
  page: Page,
  request: APIRequestContext,
  email: string,
): Promise<void> {
  await page.goto("/profil");
  await expect(page.getByRole("button", { name: "Kirim email verifikasi" })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "Kirim email verifikasi" }).click();
  await expect(page.getByText(/Email verifikasi terkirim/)).toBeVisible({ timeout: 10_000 });

  let code = "";
  await expect
    .poll(
      async () => {
        const res = await request.get(
          "http://127.0.0.1:9099/emulator/v1/projects/finance-gen-z/oobCodes",
        );
        if (!res.ok()) return "";
        const raw = (await res.json()) as unknown;
        const data = raw as EmulatorOobResponse;
        const match = [...(data.oobCodes ?? [])]
          .reverse()
          .find((entry) => entry.email === email && entry.requestType === "VERIFY_EMAIL");
        code = match?.oobCode ?? "";
        return code;
      },
      { timeout: 15_000 },
    )
    .not.toBe("");

  await page.goto(`/auth/aksi?mode=verifyEmail&oobCode=${encodeURIComponent(code)}`);
  await expect(page.getByText(/Email kamu berhasil diverifikasi/)).toBeVisible({ timeout: 10_000 });

  await page.goto("/profil");
  const checkBtn = page.getByRole("button", { name: "Sudah, cek lagi" });
  if (await checkBtn.isVisible().catch(() => false)) {
    await checkBtn.click();
  }
  await expect(page.getByText("Terverifikasi", { exact: true })).toBeVisible({ timeout: 10_000 });
}

test.describe("M10 Mode Berdua e2e (Invite, Accept, Hidden Wallet Isolation, Read-Only Mode, Offline, Unlink)", () => {
  test("links two users, isolates hidden wallet everywhere, hides writes in partner mode, handles offline, and unlinks cleanly", async ({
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

    const suffix = String(Date.now()).slice(-6);
    const password = "PasswordAman123!";
    const emailA = `sari.${suffix}@example.com`;
    const handleA = `sari_${suffix}`;
    const emailB = `bima.${suffix}@example.com`;
    const handleB = `bima_${suffix}`;

    // 1. User A (Sari): onboard, verify email, add hidden wallet, add visible + hidden tx
    await registerAndOnboard({
      page,
      email: emailA,
      password,
      name: "Sari",
      handle: handleA,
      walletName: "Tunai",
      initialMillions: "1",
    });
    await verifyEmailViaEmulator(page, request, emailA);

    await page
      .getByRole("link", { name: "Beranda", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("link", { name: "Kelola dompet" }).click();
    await expect(page).toHaveURL(/\/dompet/, { timeout: 10_000 });
    await page.getByRole("button", { name: "Tambah dompet" }).first().click();
    await page.getByLabel("Nama dompet").fill("Dompet Rahasia");
    await page.getByRole("button", { name: "Bank", exact: true }).click();
    await page.getByLabel("Saldo awal").fill("5000000");
    await page.getByLabel("Sembunyikan dari Mode Berdua").check();
    await page.getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByText("Dompet Rahasia")).toBeVisible({ timeout: 10_000 });

    // Record visible expense Rp45.000 in Tunai
    await page
      .getByRole("link", { name: "Beranda", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL(/\/$/);
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("dialog").getByLabel("Nominal", { exact: true }).fill("45000");
    await page.getByRole("dialog").getByLabel("Dompet", { exact: true }).selectOption({
      label: "Tunai",
    });
    await page.getByRole("dialog").getByLabel("Catatan (opsional)").fill("Kopi Pagi");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    // Record hidden expense Rp300.000 in Dompet Rahasia
    await page
      .getByRole("button", { name: "Catat", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("dialog").getByLabel("Nominal", { exact: true }).fill("300000");
    await page.getByRole("dialog").getByLabel("Dompet", { exact: true }).selectOption({
      label: "Dompet Rahasia",
    });
    await page.getByRole("dialog").getByLabel("Catatan (opsional)").fill("RahasiaStore");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan" }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    // Set Bagi Dana on /anggaran
    await page
      .getByRole("link", { name: "Anggaran", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL(/\/anggaran/, { timeout: 10_000 });
    await page.getByLabel("Nominal total dana (Rp)").fill("1000000");
    await page.getByRole("button", { name: "50/30/20", exact: true }).click();
    await page.getByRole("button", { name: "Simpan pembagian" }).click();
    await expect(page.getByText("Pembagian dana tersimpan.")).toBeVisible({ timeout: 10_000 });
    await page
      .getByRole("link", { name: "Beranda", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page.getByText("Tersimpan", { exact: true })).toBeVisible({ timeout: 15_000 });

    // Log out A via Lainnya
    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Keluar akun" }).click();
    await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();

    // 2. User B (Bima): onboard, verify email, invite @sari_<suffix>
    await registerAndOnboard({
      page,
      email: emailB,
      password,
      name: "Bima",
      handle: handleB,
      walletName: "BCA Utama",
      initialMillions: "2",
    });
    await verifyEmailViaEmulator(page, request, emailB);

    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("link", { name: /Mode Berdua/ }).click();
    await expect(page).toHaveURL(/\/berdua/, { timeout: 10_000 });
    await page.getByLabel("@ID pasangan").fill(handleA);
    await page.getByRole("button", { name: "Kirim undangan" }).click();
    await expect(page.getByText(`Undangan dikirim ke @${handleA}. Menunggu diterima.`)).toBeVisible(
      { timeout: 10_000 },
    );

    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Keluar akun" }).click();
    await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();

    // 3. Log in A -> sees Home invite banner -> Accept in /berdua
    await page.getByLabel("Email", { exact: true }).fill(emailA);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText(`@${handleB} mengajak kamu Mode Berdua`)).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Lihat detail" }).click();
    await expect(page).toHaveURL(/\/berdua/);
    await page.getByRole("button", { name: "Terima" }).click();
    await expect(page.getByText(`Terhubung dengan @${handleB}.`)).toBeVisible({ timeout: 10_000 });

    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Keluar akun" }).click();
    await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();

    // 4. Log in B -> switch to Sari -> verify isolation, read-only UI, budgets, screenshots & offline notice
    await page.getByLabel("Email", { exact: true }).fill(emailB);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Halo, Bima" })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("tab", { name: "Sari" }).click();
    await expect(page.getByText(`Melihat data @${handleA} · hanya lihat`)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText("(1 dompet disembunyikan)")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Rp955.000")).toBeVisible();
    await expect(page.getByText("Kopi Pagi")).toBeVisible();
    await expect(page.getByText("Dompet Rahasia")).toHaveCount(0);
    await expect(page.getByText("RahasiaStore")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Catat" })).toHaveCount(0);

    // 375px light screenshot on Beranda Partner Mode
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: resolve(screenshotsDir, "m10-partner-375-light.png"),
      fullPage: false,
      animations: "disabled",
    });

    // Check Catatan & Anggaran partner isolation via SPA navigation
    await page.setViewportSize({ width: 1280, height: 800 });
    await page
      .getByRole("link", { name: "Catatan", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL(/\/catatan/);
    await expect(page.getByText(`Melihat data @${handleA} · hanya lihat`)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText("Kopi Pagi")).toBeVisible();
    await expect(page.getByText("RahasiaStore")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Catat" })).toHaveCount(0);

    await page
      .getByRole("link", { name: "Anggaran", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL(/\/anggaran/);
    await expect(page.getByText("Realisasi tidak menyertakan 1 dompet tersembunyi.")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText("Rp45.000 / Rp500.000")).toBeVisible();
    await expect(page.getByRole("button", { name: "Simpan pembagian" })).toHaveCount(0);

    // Offline warning check in partner mode
    await context.setOffline(true);
    await expect(page.getByText("Data pasangan butuh internet.")).toBeVisible({ timeout: 5000 });
    await context.setOffline(false);

    // Dark 1280px screenshot on /berdua linked screen
    await page.getByRole("link", { name: "Lainnya" }).filter({ visible: true }).click();
    await page.getByRole("link", { name: /Mode Berdua/ }).click();
    await expect(page).toHaveURL(/\/berdua/);
    await expect(page.getByText(`@${handleA}`)).toBeVisible({ timeout: 10_000 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: resolve(screenshotsDir, "m10-partner-1280-dark.png"),
      fullPage: false,
      animations: "disabled",
    });

    // 5. Unlink from B -> log in A -> sees "@bima_... mengakhiri Mode Berdua."
    await page.getByRole("button", { name: "Putus Mode Berdua" }).click();
    await page.getByRole("button", { name: "Ya, putus sekarang" }).click();
    await expect(page.getByText("Mode Berdua diakhiri.")).toBeVisible({ timeout: 10_000 });

    await page
      .getByRole("link", { name: "Lainnya", exact: true })
      .filter({ visible: true })
      .click();
    await page.getByRole("button", { name: "Keluar akun" }).click();
    await expect(page.getByRole("heading", { name: "Masuk ke Finance Gen Z&M" })).toBeVisible();

    await page.getByLabel("Email", { exact: true }).fill(emailA);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText(`@${handleB} mengakhiri Mode Berdua.`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("tab", { name: "Bima" })).toHaveCount(0);
  });
});
