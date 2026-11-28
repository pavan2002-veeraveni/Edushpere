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

  test("assessor signs in and grades assigned submission with weighted rubric", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Assessor" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/assessor/);
    await expect(page.getByRole("heading", { name: "Assessor Evaluation Queue" })).toBeVisible();
    await expect(page.getByText("Production Reverse Proxy & Backup Runbook").first()).toBeVisible();

    await page.getByLabel("Feedback Summary").fill("Solid Nginx hardening and verified pg_restore evidence.");
    await page.getByRole("button", { name: "Submit Grade & Feedback" }).click();
    await expect(page.getByText(/Submission graded: \d+(\.\d+)?% \(PASSED\)/)).toBeVisible();
  });

  test("admin signs in and views platform governance console", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Admin" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByRole("heading", { name: "Administrator Console" })).toBeVisible();
    await expect(page.getByText("Cohort Score Distribution")).toBeVisible();
    await expect(page.getByText("User & RBAC Role Management")).toBeVisible();
    await expect(page.getByText("Service Readiness, Integrations & Sandbox Mail")).toBeVisible();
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

  test("course author builds and publishes live quiz course, then learner completes quiz end-to-end", async ({ page }) => {
    const ts = Date.now();
    const courseTitle = `E2E Quiz Course ${ts}`;
    const courseSlug = `e2e-quiz-${ts}`;

    await page.goto("/login");
    await page.getByRole("button", { name: "Course Author" }).click();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/author/);

    await page.locator("#c-title").fill(courseTitle);
    await page.locator("#c-slug").fill(courseSlug);
    await page.locator("#c-desc").fill("Automated curriculum authoring and live quiz grading verification.");
    await page.getByRole("button", { name: "Create Draft Course" }).click();
    await expect(page.getByText(`Draft course '${courseTitle}' created!`)).toBeVisible();

    await page.getByPlaceholder("New topic title...").fill("Module 1: Core Concepts");
    await page.getByRole("button", { name: "Add Topic" }).click();
    await expect(page.getByText("Topic added to curriculum.")).toBeVisible();

    await page.getByPlaceholder("Lesson title...").fill("Lesson 1 Overview");
    await page.getByRole("button", { name: "Add Lesson" }).click();
    await expect(page.getByText("Lesson added to selected topic.")).toBeVisible();

    await page.getByPlaceholder("New quiz / exam title...").fill("E2E Security Checkpoint");
    await page.getByRole("button", { name: "Create Quiz" }).click();
    await expect(page.getByText(/Assessment created/i)).toBeVisible();

    await page.getByPlaceholder("Question prompt...").fill("Which HTTP code indicates a resource conflict?");
    await page.getByPlaceholder("Option A *").fill("409 Conflict");
    await page.getByPlaceholder("Option B *").fill("201 Created");
    await page.getByRole("button", { name: "Add MCQ Question" }).click();
    await expect(page.getByText("MCQ question saved to assessment.")).toBeVisible();

    await page.getByRole("button", { name: "Publish Course" }).click();
    await expect(page.getByText(/Course published/i)).toBeVisible();

    await page.locator("aside").getByRole("button", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    const learnerEmail = `e2e.quiz.learner.${ts}@edusphere.local`;
    await page.goto("/register");
    await page.getByLabel("Full Name").fill("Quiz Taker");
    await page.getByLabel("Email").fill(learnerEmail);
    await page.getByLabel("Password").fill("EduSphere@2026");
    await page.getByRole("button", { name: "Create Learner Account" }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/catalog");
    await page.getByLabel("Search courses").fill(courseTitle);
    await expect(page.getByRole("heading", { name: courseTitle })).toBeVisible();
    await page.getByRole("link", { name: "View Details & Syllabus" }).first().click();

    await page.getByRole("button", { name: "Enroll Now" }).click();
    await expect(page.getByText(/enrolled successfully/i)).toBeVisible();

    await page.getByRole("link", { name: "Open" }).first().click();
    await expect(page).toHaveURL(/\/lessons\//);
    await page.getByRole("button", { name: "Mark Lesson Complete" }).click();
    await expect(page.getByText(/marked as completed/i)).toBeVisible();
    await page.getByRole("link", { name: "Back to Course" }).click();

    await page.getByRole("link", { name: /E2E Security Checkpoint/i }).click();
    await expect(page).toHaveURL(/\/assessments\//);
    await page.getByRole("button", { name: "Start Assessment Attempt" }).click();
    await expect(page.getByText("Which HTTP code indicates a resource conflict?")).toBeVisible();
    await page.getByText("409 Conflict").click();
    await page.getByRole("button", { name: "Submit Assessment" }).click();

    await expect(page.getByText("Assessment Graded")).toBeVisible();
    await expect(page.getByText(/100%.*PASSED/)).toBeVisible();
  });
});
