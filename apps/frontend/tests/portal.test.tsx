import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import LoginPage from "@/app/(auth)/login/page";
import LearnerDashboardPage from "@/app/(learner)/dashboard/page";
import CourseCatalogPage from "@/app/(learner)/catalog/page";
import SettingsPage from "@/app/(learner)/settings/page";
import AssessorPortalPage from "@/app/(assessor)/assessor/page";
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

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

describe("EduSphere Frontend Component & RBAC UI Tests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates login form inputs and renders quick-fill demo portal buttons", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ error: { message: "Not logged in" } }, 401))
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
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: {
            id: "u1",
            email: "learner@edusphere.local",
            fullName: "Maya Lin",
            roles: ["LEARNER"]
          }
        })
      )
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

  it("renders learner dashboard notifications and marks all notifications read", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/users/me")) {
        return jsonResponse({
          success: true,
          data: { id: "u1", email: "learner@edusphere.local", fullName: "Maya Lin", roles: ["LEARNER"] }
        });
      }
      if (url.endsWith("/enrollments/me")) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.endsWith("/grades/me") || url.endsWith("/certificates/me")) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.endsWith("/notifications/me")) {
        return jsonResponse({
          success: true,
          data: {
            unreadCount: 1,
            notifications: [
              { id: "n1", title: "Assignment Graded", body: "Your submission passed.", readAt: null }
            ]
          }
        });
      }
      if (url.endsWith("/notifications/read-all") && init?.method === "PATCH") {
        return jsonResponse({ success: true, data: { updated: true } });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<LearnerDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("Assignment Graded")).toBeInTheDocument();
    });
    expect(screen.getByText("1 new")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /mark all read/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/notifications/read-all"),
        expect.objectContaining({ method: "PATCH" })
      );
    });
  });

  it("renders catalog courses and handles level filtering", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/users/me")) {
        return jsonResponse({
          success: true,
          data: { id: "u1", email: "learner@edusphere.local", fullName: "Maya Lin", roles: ["LEARNER"] }
        });
      }
      if (url.endsWith("/courses/categories")) {
        return jsonResponse({
          success: true,
          data: [{ id: "cat1", slug: "cloud-devops", name: "Cloud & DevOps" }]
        });
      }
      if (url.includes("/courses")) {
        if (url.includes("level=ADVANCED")) {
          return jsonResponse({ success: true, data: [] });
        }
        return jsonResponse({
          success: true,
          data: [
            {
              id: "c1",
              slug: "ts-arch",
              title: "TypeScript & Distributed Systems",
              description: "Build resilient backend systems.",
              level: "INTERMEDIATE",
              priceCents: 0,
              currency: "USD",
              status: "PUBLISHED",
              requireSequential: true,
              passingScorePct: 70,
              estimatedHours: 8,
              _count: { topics: 2, enrollments: 5 }
            }
          ]
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<CourseCatalogPage />);

    await waitFor(() => {
      expect(screen.getByText("TypeScript & Distributed Systems")).toBeInTheDocument();
    });

    await userEvent.selectOptions(screen.getByLabelText("Filter by level"), "ADVANCED");
    await waitFor(() => {
      expect(screen.getByText(/no published courses matched/i)).toBeInTheDocument();
    });
  });

  it("saves profile info and notification delivery preferences in Settings", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/users/me") && (!init?.method || init.method === "GET")) {
        return jsonResponse({
          success: true,
          data: {
            id: "u1",
            email: "learner@edusphere.local",
            fullName: "Maya Lin",
            roles: ["LEARNER"],
            timezone: "UTC",
            bio: "Systems engineer",
            notificationPreferences: {
              emailEnabled: true,
              inAppEnabled: true,
              calendarEnabled: false
            }
          }
        });
      }
      if (url.endsWith("/users/me") && init?.method === "PATCH") {
        return jsonResponse({ success: true, data: {} });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<SettingsPage />);

    await waitFor(() => {
      expect(screen.getByLabelText(/full name/i)).toHaveValue("Maya Lin");
    });

    const calendarCheckbox = screen.getByLabelText(/calendar & assignment deadline/i);
    expect(calendarCheckbox).not.toBeChecked();
    await userEvent.click(calendarCheckbox);
    await userEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(screen.getByText(/profile and notification preferences saved/i)).toBeInTheDocument();
    });
  });

  it("submits weighted rubric scores from Assessor Evaluation Queue", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/users/me")) {
        return jsonResponse({
          success: true,
          data: { id: "a1", email: "assessor@edusphere.local", fullName: "David Chen", roles: ["ASSESSOR"] }
        });
      }
      if (url.endsWith("/submissions")) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: "sub1",
              status: "SUBMITTED",
              submittedAt: new Date().toISOString(),
              attemptNumber: 1,
              isLate: false,
              learner: { id: "u2", fullName: "Jordan Brooks", email: "learner2@edusphere.local" },
              assignment: { id: "as1", title: "Runbook Review", maxScore: 100, course: { id: "c2", title: "Cloud Containers" } },
              files: [],
              grades: []
            }
          ]
        });
      }
      if (url.endsWith("/submissions/sub1")) {
        return jsonResponse({
          success: true,
          data: {
            id: "sub1",
            status: "SUBMITTED",
            submissionText: "Implemented TLS headers.",
            learner: { fullName: "Jordan Brooks", email: "learner2@edusphere.local" },
            assignment: {
              title: "Runbook Review",
              maxScore: 100,
              rubric: {
                title: "Ops Rubric",
                criteria: [{ id: "crit1", title: "TLS Hardening", maxPoints: 50, weight: 1 }]
              }
            },
            files: [],
            grades: []
          }
        });
      }
      if (url.endsWith("/submissions/sub1/grade") && init?.method === "POST") {
        return jsonResponse({ success: true, data: { grade: { percentage: 86, passed: true } } }, 201);
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<AssessorPortalPage />);

    await waitFor(() => {
      expect(screen.getByText(/rubric scoring/i)).toBeInTheDocument();
    });

    await userEvent.type(screen.getByLabelText(/feedback summary/i), "Strong operational hygiene.");
    await userEvent.click(screen.getByRole("button", { name: /submit grade & feedback/i }));

    await waitFor(() => {
      expect(screen.getByText(/submission graded: 86% \(passed\)/i)).toBeInTheDocument();
    });
  });
});
