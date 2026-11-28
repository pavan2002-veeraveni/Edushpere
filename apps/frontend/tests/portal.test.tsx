import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/(auth)/login/page";
import { AuthProvider } from "@/features/authentication/auth-context";
import { PortalShell } from "@/components/ui/portal-shell";

function renderWithProviders(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>
  );
}

describe("EduSphere Frontend Component & RBAC UI Tests", () => {
  it("validates login form inputs and renders quick-fill demo portal buttons", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: "Not logged in" } })
      })
    );

    renderWithProviders(<LoginPage />);

    const submitBtn = screen.getByRole("button", { name: /sign in/i });
    await userEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Instructor" }));
    expect(screen.getByLabelText(/email/i)).toHaveValue("instructor@edusphere.local");
  });

  it("blocks restricted portal rendering when authenticated user lacks required role", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: {
            id: "u1",
            email: "learner@edusphere.local",
            fullName: "Maya Lin",
            roles: ["LEARNER"]
          }
        })
      })
    );

    renderWithProviders(
      <PortalShell title="Admin Console" allowedRoles={["ADMIN"]}>
        <div>Secret Admin Data</div>
      </PortalShell>
    );

    await waitFor(() => {
      expect(screen.getByText(/access restricted/i)).toBeInTheDocument();
    });
    expect(screen.queryByText("Secret Admin Data")).not.toBeInTheDocument();
  });
});
