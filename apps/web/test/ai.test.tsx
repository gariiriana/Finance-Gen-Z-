import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiDataCard } from "../src/features/ai/AiDataCard.js";
import * as writer from "../src/sync/writer.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("M12 AiDataCard (Summary Export Link + Voice Draft Safety)", () => {
  it("renders summary DataCard with export link matching from..to period", () => {
    render(
      <MemoryRouter>
        <AiDataCard
          card={{
            kind: "summary",
            from: "2026-12-01",
            to: "2026-12-31",
            income: 5_000_000,
            expense: 1_250_000,
            net: 3_750_000,
            txCount: 14,
          }}
          sourceMeta={{ txCount: 14, from: "2026-12-01", to: "2026-12-31" }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Rp5\.000\.000/)).toBeInTheDocument();
    expect(screen.getByText(/Rp1\.250\.000/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Ekspor rekap ini" });
    expect(link).toHaveAttribute("href", "/ekspor?from=2026-12-01&to=2026-12-31");
  });

  it("does not write draft transactions until Simpan semua is clicked", async () => {
    const spy = vi.spyOn(writer, "upsertTransactionLocal").mockResolvedValue({
      id: "saved-1",
      userId: "u1",
      type: "expense",
      amount: 15_000,
      walletId: "w1",
      toWalletId: null,
      categoryId: "c1",
      goalId: null,
      note: "Beli bakso",
      merchant: null,
      items: "[]",
      occurredAt: 1_700_000_000_000,
      localDate: "2026-12-01",
      month: "2026-12",
      receiptIds: "[]",
      source: "voice",
      recurringId: null,
      updatedSeq: 0,
      deleted: 0,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    });

    const onSaved = vi.fn();

    render(
      <MemoryRouter>
        <AiDataCard
          userId="u1"
          wallets={[
            {
              id: "w1",
              userId: "u1",
              name: "Tunai",
              type: "cash",
              openingBalance: 100_000,
              balance: 100_000,
              color: "#7B1F24",
              hiddenFromPartner: 0,
              archived: 0,
              sort: 0,
              updatedSeq: 1,
              deleted: 0,
              createdAt: 1,
              updatedAt: 1,
            },
          ]}
          categories={[
            {
              id: "c1",
              userId: "u1",
              name: "Makan & Minum",
              kind: "expense",
              icon: "utensils",
              color: "#B4533F",
              archived: 0,
              sort: 0,
              updatedSeq: 1,
              deleted: 0,
              updatedAt: 1,
            },
          ]}
          card={{
            kind: "draft",
            items: [
              {
                tempId: "d1",
                type: "expense",
                amount: 15_000,
                categoryId: "c1",
                walletId: "w1",
                toWalletId: null,
                note: "Beli bakso",
                merchant: null,
                occurredAt: Date.UTC(2026, 11, 2, 5, 0, 0),
                needsReview: ["wallet"],
              },
            ],
          }}
          onDraftSaved={onSaved}
        />
      </MemoryRouter>,
    );

    expect(spy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Simpan transaksi" }));

    await vi.waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(1);
    });
    expect(spy.mock.calls[0]?.[1]).toMatchObject({
      type: "expense",
      amount: 15_000,
      source: "voice",
    });
    expect(onSaved).toHaveBeenCalledWith(1);
  });
});
