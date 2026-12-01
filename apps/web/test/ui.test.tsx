import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../src/App.js";
import { ID_TEXT } from "../src/i18n/id.js";

describe("M1 Design system (/dev/ui)", () => {
  it("toggles between light and dark theme", () => {
    render(
      <MemoryRouter initialEntries={["/dev/ui"]}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    fireEvent.click(screen.getByRole("button", { name: ID_TEXT.devUi.themeToggleDark }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("updates nominal via NumericKeypad and formats with Unicode minus in UI", () => {
    render(
      <MemoryRouter initialEntries={["/dev/ui"]}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Rp45.000").length).toBeGreaterThan(0);
    expect(screen.getByText("\u2212Rp45.000")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: ID_TEXT.keypad.backspaceLabel }));
    expect(screen.getAllByText("Rp4.500").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: ID_TEXT.keypad.thousand }));
    expect(screen.getAllByText("Rp4.500.000").length).toBeGreaterThan(0);
  });

  it("shows over-budget warning with icon and Indonesian text", () => {
    render(
      <MemoryRouter initialEntries={["/dev/ui"]}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getByText("Lewat Rp120.000")).toBeInTheDocument();
  });
});
