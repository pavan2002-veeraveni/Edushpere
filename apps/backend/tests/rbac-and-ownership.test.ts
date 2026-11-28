import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { resetAndSeedTestBase } from "./helpers/testSetup.js";

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post("/api/v1/auth/login").send({
    email,
    password: "TestPass@123"
  });
  return res.body.data.accessToken as string;
}

describe("RBAC & Resource-Level Authorization (Assessment 04)", () => {
  let ctx: Awaited<ReturnType<typeof resetAndSeedTestBase>>;

  beforeEach(async () => {
    ctx = await resetAndSeedTestBase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects unauthenticated access to protected endpoints", async () => {
    const res = await request(app).get("/api/v1/users/me");
    expect(res.status).toBe(401);
  });

  it("blocks learners from staff/admin endpoints and prevents IDOR", async () => {
    const learnerToken = await loginAs("learner@test.local");
    const learner2Token = await loginAs("learner2@test.local");

    // Learner cannot create courses
    const createCourse = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({
        slug: "unauthorized-course",
        title: "Unauthorized Course",
        description: "Should be blocked by RBAC"
      });
    expect(createCourse.status).toBe(403);

    // Learner cannot view admin audit logs or users list
    const usersList = await request(app)
      .get("/api/v1/users")
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(usersList.status).toBe(403);

    const auditLogs = await request(app)
      .get("/api/v1/admin/audit-logs")
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(auditLogs.status).toBe(403);

    // IDOR: Learner 1 cannot inspect Learner 2 profile
    const idorProfile = await request(app)
      .get(`/api/v1/users/${ctx.learner2.id}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(idorProfile.status).toBe(403);

    // IDOR: Learner 2 cannot read Learner 1 analytics
    const idorAnalytics = await request(app)
      .get(`/api/v1/analytics/learners/${ctx.learner.id}`)
      .set("Authorization", `Bearer ${learner2Token}`);
    expect(idorAnalytics.status).toBe(403);
  });

  it("enforces course ownership and distinguishes author/instructor/assessor/admin roles", async () => {
    const authorToken = await loginAs("author@test.local");
    const instructorToken = await loginAs("instructor@test.local");
    const assessorToken = await loginAs("assessor@test.local");
    const adminToken = await loginAs("admin@test.local");

    // Author creates course
    const created = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        slug: "rbac-owned-course",
        title: "RBAC Owned Course",
        description: "Testing course ownership across roles."
      });
    expect(created.status).toBe(201);
    const courseId = created.body.data.id as string;

    // Unassigned instructor cannot modify or view draft course
    const otherInstructorEdit = await request(app)
      .patch(`/api/v1/courses/${courseId}`)
      .set("Authorization", `Bearer ${instructorToken}`)
      .send({ title: "Hijacked Title" });
    expect(otherInstructorEdit.status).toBe(403);

    // Assessor cannot create topics/courses
    const assessorCreateTopic = await request(app)
      .post(`/api/v1/courses/${courseId}/topics`)
      .set("Authorization", `Bearer ${assessorToken}`)
      .send({ title: "Illegal Topic" });
    expect(assessorCreateTopic.status).toBe(403);

    // Admin can manage roles and access any course
    const roleUpdate = await request(app)
      .put(`/api/v1/users/${ctx.instructor.id}/roles`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ roles: ["INSTRUCTOR", "ASSESSOR"] });
    expect(roleUpdate.status).toBe(200);
    expect(roleUpdate.body.data.roles).toContain("ASSESSOR");
  });
});
