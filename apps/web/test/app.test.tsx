import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App.js";
import { AuthProvider } from "../src/features/auth/AuthProvider.js";
import { ID_TEXT } from "../src/i18n/id.js";

describe("App auth routing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated visitors on / to /masuk", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: ID_TEXT.auth.loginTitle })).toBeInTheDocument();
    });
  });
});
