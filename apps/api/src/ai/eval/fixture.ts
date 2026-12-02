import { defaultCategoryId, defaultWalletId, type SyncMutation } from "@fgzm/shared";

/**
 * Generates deterministic 6-month (2026-07 to 2026-12), 420-transaction fixture
 * for PRD F14 evaluation tests, plus exact ground-truth aggregates.
 */
export function buildSixMonthEvalFixture(uid: string): {
  mutations: SyncMutation[];
  monthlyExpenses: Record<string, number>;
  monthlyIncomes: Record<string, number>;
  totalSixMonthExpense: number;
  totalSixMonthIncome: number;
  txCount: number;
  kopiMatchCount: number;
  kopiTotalAmount: number;
} {
  const walletTunai = defaultWalletId(uid);
  const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  const catMakan = defaultCategoryId(uid, "makan");
  const catTransport = defaultCategoryId(uid, "transport");
  const catBelanja = defaultCategoryId(uid, "belanja");
  const catTagihan = defaultCategoryId(uid, "tagihan");
  const catGaji = defaultCategoryId(uid, "gaji");

  const mutations: SyncMutation[] = [];
  const monthlyExpenses: Record<string, number> = {};
  const monthlyIncomes: Record<string, number> = {};
  let totalSixMonthExpense = 0;
  let totalSixMonthIncome = 0;
  let kopiMatchCount = 0;
  let kopiTotalAmount = 0;
  let seqIdx = 0;

  for (let mIdx = 0; mIdx < months.length; mIdx += 1) {
    const month = months[mIdx] ?? "2026-12";
    monthlyExpenses[month] = 0;
    monthlyIncomes[month] = 0;

    // 1 salary income per month
    seqIdx += 1;
    const salary = 7_500_000;
    const salaryDate = `${month}-25`;
    monthlyIncomes[month] = (monthlyIncomes[month] ?? 0) + salary;
    totalSixMonthIncome += salary;
    const salaryTs = Date.parse(`${salaryDate}T09:00:00+07:00`);
    const salaryTxId = `eval-tx-${String(seqIdx).padStart(4, "0")}`;
    mutations.push({
      mutationId: `eval-mut-${String(seqIdx).padStart(4, "0")}`,
      entity: "transaction",
      op: "upsert",
      id: salaryTxId,
      clientTs: salaryTs,
      payload: {
        id: salaryTxId,
        type: "income",
        amount: salary,
        walletId: walletTunai,
        categoryId: catGaji,
        note: `Gaji bulan ${month}`,
        merchant: "PT Nusantara Digital",
        items: [],
        occurredAt: salaryTs,
        receiptIds: [],
        source: "manual",
      },
    });

    // 69 expenses per month -> 70 tx/month * 6 months = 420 transactions total
    for (let i = 0; i < 69; i += 1) {
      seqIdx += 1;
      const dayNum = (i % 28) + 1;
      const localDate = `${month}-${String(dayNum).padStart(2, "0")}`;
      let categoryId = catMakan;
      let amount = 25_000 + mIdx * 1_000;
      let note = "Makan siang";
      let merchant = "Warteg Bahari";

      if (i % 6 === 0) {
        categoryId = catMakan;
        amount = 28_000;
        note = "Es kopi susu";
        merchant = "Kopi Kenangan";
        kopiMatchCount += 1;
        kopiTotalAmount += amount;
      } else if (i % 5 === 0) {
        categoryId = catTransport;
        amount = 18_000;
        note = "Gojek ke kantor";
        merchant = "Gojek";
      } else if (i % 7 === 0) {
        categoryId = catBelanja;
        amount = 85_000;
        note = "Belanja kebutuhan";
        merchant = "Alfamart";
      } else if (i === 1) {
        categoryId = catTagihan;
        amount = 320_000;
        note = "Internet WiFi";
        merchant = "IndiHome";
      }

      monthlyExpenses[month] = (monthlyExpenses[month] ?? 0) + amount;
      totalSixMonthExpense += amount;

      const txTs = Date.parse(`${localDate}T12:15:00+07:00`);
      const expTxId = `eval-tx-${String(seqIdx).padStart(4, "0")}`;
      mutations.push({
        mutationId: `eval-mut-${String(seqIdx).padStart(4, "0")}`,
        entity: "transaction",
        op: "upsert",
        id: expTxId,
        clientTs: txTs,
        payload: {
          id: expTxId,
          type: "expense",
          amount,
          walletId: walletTunai,
          categoryId,
          note,
          merchant,
          items: [],
          occurredAt: txTs,
          receiptIds: [],
          source: "manual",
        },
      });
    }
  }

  return {
    mutations,
    monthlyExpenses,
    monthlyIncomes,
    totalSixMonthExpense,
    totalSixMonthIncome,
    txCount: mutations.length,
    kopiMatchCount,
    kopiTotalAmount,
  };
}
