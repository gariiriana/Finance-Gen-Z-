import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.js";
import { ID_TEXT } from "../src/i18n/id.js";

describe("App foundation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders app title and connected server status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<App />);

    expect(screen.getByRole("heading", { name: ID_TEXT.appName })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("health-status")).toHaveTextContent(ID_TEXT.apiReady);
    });
  });
});
