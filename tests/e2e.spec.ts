import { expect, test } from "@playwright/test";

test.describe("EduSphere LMS End-to-End Browser Verification", () => {
  test("public landing catalog and certificate verification work end-to-end", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "EduSphere", exact: true })).toBeVisible();
    await expect(page.getByText("TypeScript & Distributed Systems Architecture")).toBeVisible();

    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page).toHaveURL(/\/verify\/EDU-2026-DEMO000001/);
    await expect(page.getByText("Authentic Credential")).toBeVisible();
    await expect(page.getByText("Maya Lin")).toBeVisible();
  });

  test("learner signs in, explores dashboard/catalog, and views earned certificate", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Learner" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: "Learner Dashboard" })).toBeVisible();
    await expect(page.getByText("Cloud-Native Containers & Kubernetes")).toBeVisible();

    await page.getByRole("link", { name: "Certificates", exact: true }).click();
    await expect(page).toHaveURL(/\/certificates/);
    await expect(page.getByText("EDU-2026-DEMO000001")).toBeVisible();
  });

  test("instructor signs in and inspects live FastAPI analytics & at-risk learners", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Instructor" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/instructor/);
    await expect(page.getByRole("heading", { name: "Instructor Hub" })).toBeVisible();
    const courseSelect = page.getByLabel("Active Course:");
    const cloudOpt = await courseSelect.locator("option", { hasText: "Cloud-Native Containers" }).getAttribute("value");
    if (cloudOpt) {
      await courseSelect.selectOption(cloudOpt);
    }
    await expect(page.getByText("At-Risk Learner Indicators")).toBeVisible();
    await expect(page.getByText("Jordan Brooks").first()).toBeVisible();
  });

  test("course author signs in and accesses versioning and CSV import studio", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Course Author" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/author/);
    await expect(page.getByRole("heading", { name: "Course Authoring Workspace" })).toBeVisible();
    await expect(page.getByText("Versioning & Publishing Governance")).toBeVisible();
    await expect(page.getByText("Bulk Question CSV Import")).toBeVisible();
  });

  test("assessor signs in and inspects assigned grading queue", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Assessor" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/assessor/);
    await expect(page.getByRole("heading", { name: "Assessor Evaluation Queue" })).toBeVisible();
    await expect(page.getByText("Production Reverse Proxy & Backup Runbook")).toBeVisible();
  });

  test("admin signs in and views platform governance console", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Admin" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByRole("heading", { name: "Administrator Console" })).toBeVisible();
    await expect(page.getByText("Cohort Score Distribution")).toBeVisible();
    await expect(page.getByText("User & RBAC Role Management")).toBeVisible();
  });

  test("new learner registers, enrolls in course, completes lesson 1, and triggers live BullMQ outbox", async ({ page }) => {
    const uniqueEmail = `e2e.learner.${Date.now()}@edusphere.local`;
    await page.goto("/register");
    await page.getByLabel("Full Name").fill("E2E Test Learner");
    await page.getByLabel("Email").fill(uniqueEmail);
    await page.getByLabel("Password").fill("EduSphere@2026");
    await page.getByRole("button", { name: "Create Learner Account" }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByRole("link", { name: "Course Catalog", exact: true }).click();
    await expect(page).toHaveURL(/\/catalog/);

    await expect(page.getByRole("heading", { name: "Enterprise AI & RAG Engineering" })).toBeVisible();
    await page.getByLabel("Search courses").fill("TypeScript");
    await expect(page.getByRole("heading", { name: "Enterprise AI & RAG Engineering" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "TypeScript & Distributed Systems Architecture" })).toBeVisible();
    await page.getByRole("link", { name: "View Details & Syllabus" }).first().click();

    await expect(page.getByRole("button", { name: "Enroll Now" })).toBeVisible();
    await page.getByRole("button", { name: "Enroll Now" }).click();
    await expect(page.getByText(/enrolled successfully/i)).toBeVisible();

    await page.getByRole("link", { name: "Open" }).first().click();
    await expect(page).toHaveURL(/\/lessons\//);
    await page.getByRole("button", { name: "Mark Lesson Complete" }).click();
    await expect(page.getByText(/marked as completed/i)).toBeVisible();
  });
});
