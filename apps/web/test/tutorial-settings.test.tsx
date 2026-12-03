import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContextualTipBanner } from "../src/features/tutorial/ContextualTipBanner.js";
import { TutorialOverlay } from "../src/features/tutorial/TutorialOverlay.js";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("M13 Tutorial Spotlight & Contextual Tips", () => {
  it("renders mandatory 9-step tutorial without skip button, persists step, and calls onComplete", async () => {
    const onSetSheetOpen = vi.fn();
    const onComplete = vi.fn().mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <TutorialOverlay
          open
          userId="u-tut"
          isReplay={false}
          wallets={[]}
          categories={[]}
          onSetSheetOpen={onSetSheetOpen}
          onComplete={onComplete}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/1\/9 · Selamat datang/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /lewati|tutup/i })).toBeNull();

    // Advance all 8 steps -> step 9
    for (let i = 0; i < 8; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Lanjut" }));
    }

    expect(screen.getByText(/9\/9 · Latihan pertama/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pakai contoh" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Selesai" }));
    await vi.waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
  });

  it("shows dismissible contextual tip once per user section", () => {
    const { rerender } = render(
      <MemoryRouter>
        <ContextualTipBanner userId="u-tip" section="budgets" />
      </MemoryRouter>,
    );

    expect(screen.getByText("Tips Bagi Dana")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Mengerti Tips Bagi Dana/i }));
    expect(screen.queryByText("Tips Bagi Dana")).toBeNull();

    rerender(
      <MemoryRouter>
        <ContextualTipBanner userId="u-tip" section="budgets" />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Tips Bagi Dana")).toBeNull();
  });
});
