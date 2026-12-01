import "fake-indexeddb/auto";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecordsPage } from "../src/features/transactions/RecordsPage.js";
import { clearLocalDatabase, localDb, setLocalDbLocked } from "../src/sync/db.js";
import { useSyncStore } from "../src/sync/engine.js";
import {
  upsertCategoryLocal,
  upsertTransactionLocal,
  upsertWalletLocal,
} from "../src/sync/writer.js";

const mockAuthValue = {
  firebaseUser: null,
  me: {
    id: "u-recap-1",
    email: "recap@example.com",
    emailVerified: true,
    displayName: "Bima",
    handle: "bima_25",
    photoSource: "none" as const,
    googlePhotoUrl: null,
    profession: null,
    city: null,
    ageRange: null,
    goals: [],
    payday: 25,
    settings: {
      theme: "light" as const,
      periodMode: "payday" as const,
      ocrConsent: "unset" as const,
      aiConsent: "unset" as const,
      monthlyIncomeEstimate: null,
    },
    shard: 0,
    onboardedAt: 1000,
    tutorialCompletedAt: null,
    pendingInvitesCount: 0,
    expiringReceiptsCount: 0,
  },
  loading: false,
  bootstrapError: null,
  pendingCredential: null,
  pendingEmail: null,
  clearPendingCredential: vi.fn(),
  getIdToken: () => Promise.resolve("tok"),
  refreshMe: () => Promise.resolve(null),
  signInEmail: vi.fn(),
  registerEmail: vi.fn(),
  signInGoogle: vi.fn(),
  signInApple: vi.fn(),
  signOut: vi.fn(),
  retryBootstrap: vi.fn(),
};

vi.mock("../src/features/auth/AuthProvider.js", () => ({
  useAuth: () => mockAuthValue,
}));

describe("M4 RecordsPage recap, filters, and granularities", () => {
  beforeEach(async () => {
    await clearLocalDatabase();
    setLocalDbLocked(false);
    useSyncStore.getState().reset();

    const w = await upsertWalletLocal("u-recap-1", {
      name: "BCA",
      type: "bank",
      openingBalance: 1_000_000,
      color: "#7B1F24",
      hiddenFromPartner: false,
      archived: false,
      sort: 0,
    });

    await upsertCategoryLocal("u-recap-1", {
      id: "cat-makan",
      name: "Makan & Minum",
      kind: "expense",
      icon: "utensils",
      color: "#B4533F",
      archived: false,
      sort: 0,
    });
    await upsertCategoryLocal("u-recap-1", {
      id: "cat-trans",
      name: "Transportasi",
      kind: "expense",
      icon: "car",
      color: "#4A5F8C",
      archived: false,
      sort: 1,
    });

    const now = Date.now();
    await upsertTransactionLocal("u-recap-1", {
      type: "expense",
      amount: 75_000,
      walletId: w.id,
      toWalletId: null,
      categoryId: "cat-makan",
      goalId: null,
      note: "Makan siang tim",
      merchant: "Warung Padang",
      items: [],
      occurredAt: now,
      receiptIds: ["rec-1"],
      source: "manual",
      recurringId: null,
    });

    await upsertTransactionLocal("u-recap-1", {
      type: "expense",
      amount: 25_000,
      walletId: w.id,
      toWalletId: null,
      categoryId: "cat-trans",
      goalId: null,
      note: "Ojek pagi",
      merchant: "Gojek",
      items: [],
      occurredAt: now - 60_000,
      receiptIds: [],
      source: "manual",
      recurringId: null,
    });

    await localDb.outbox.clear();
  });

  it("renders payday mode, segmented Harian/Mingguan/Bulanan views, search, and receipt filter", async () => {
    render(
      <MemoryRouter>
        <RecordsPage onOpenAdd={vi.fn()} onEditTx={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Periode gajian tgl 25")).toBeInTheDocument();
    expect(screen.getByText("Pengeluaran per kategori")).toBeInTheDocument();
    expect((await screen.findAllByText(/Warung Padang/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Ojek pagi/).length).toBeGreaterThan(0);

    // Switch to Mingguan -> shows 7-day Monday-Sunday chart
    fireEvent.click(screen.getByRole("tab", { name: "Mingguan" }));
    expect(screen.getByText("Pengeluaran 7 hari (Sen–Min)")).toBeInTheDocument();
    expect(screen.getByText("Sen")).toBeInTheDocument();
    expect(screen.getByText("Min")).toBeInTheDocument();

    // Search by merchant text
    const searchInput = screen.getByLabelText("Cari transaksi");
    fireEvent.change(searchInput, { target: { value: "Gojek" } });
    expect(screen.queryByText(/Warung Padang/)).not.toBeInTheDocument();
    expect(screen.getByText(/Ojek pagi/)).toBeInTheDocument();

    // Clear search and test "Ada struk" filter
    fireEvent.change(searchInput, { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Ada struk"));
    expect(screen.getByText(/Warung Padang/)).toBeInTheDocument();
    expect(screen.queryByText(/Ojek pagi/)).not.toBeInTheDocument();

    // Switch to Harian
    fireEvent.click(screen.getByRole("tab", { name: "Harian" }));
    expect(screen.queryByText("Pengeluaran 7 hari (Sen–Min)")).not.toBeInTheDocument();
    expect(screen.getByText(/Warung Padang/)).toBeInTheDocument();
  });
});
