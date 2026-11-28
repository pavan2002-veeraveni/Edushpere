import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { processCsvImportJob } from "../src/workers/worker.js";
import { resetAndSeedTestBase } from "./helpers/testSetup.js";

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post("/api/v1/auth/login").send({
    email,
    password: "TestPass@123"
  });
  return res.body.data.accessToken as string;
}

describe("Extended Backend Modules, Governance, Analytics, CSV Worker & Attachments", () => {
  let ctx: Awaited<ReturnType<typeof resetAndSeedTestBase>>;

  beforeEach(async () => {
    ctx = await resetAndSeedTestBase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("covers versioning, editorial review, course history, prerequisites, and soft delete", async () => {
    const authorToken = await loginAs("author@test.local");
    const adminToken = await loginAs("admin@test.local");
    const learnerToken = await loginAs("learner@test.local");

    // Create prerequisite course & target course
    const prereqRes = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        slug: "prereq-101",
        title: "Prerequisite Foundations",
        description: "Must be completed before advanced course."
      });
    const prereqId = prereqRes.body.data.id as string;

    const targetRes = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        slug: "advanced-201",
        title: "Advanced Course",
        description: "Requires Prerequisite Foundations."
      });
    const targetId = targetRes.body.data.id as string;

    const topic1 = await request(app)
      .post(`/api/v1/courses/${targetId}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Module 1" });
    await request(app)
      .post(`/api/v1/topics/${topic1.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Lesson 1", lessonType: "TEXT", contentMarkdown: "Adv content" });

    // Configure prerequisite, snapshot version, submit editorial review, publish, inspect history
    const prereqLink = await request(app)
      .post(`/api/v1/courses/${targetId}/prerequisites`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ prerequisiteCourseId: prereqId, minScorePct: 70 });
    expect(prereqLink.status).toBe(201);

    const verRes = await request(app)
      .post(`/api/v1/courses/${targetId}/versions`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ changelog: "Added Module 1" });
    expect(verRes.status).toBe(201);

    const revRes = await request(app)
      .post(`/api/v1/courses/${targetId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "APPROVED", notes: "Curriculum verified" });
    expect(revRes.status).toBe(201);

    const pubRes = await request(app)
      .post(`/api/v1/courses/${targetId}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ changelog: "Public release" });
    expect(pubRes.status).toBe(200);

    const histRes = await request(app)
      .get(`/api/v1/courses/${targetId}/history`)
      .set("Authorization", `Bearer ${authorToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.versions.length).toBeGreaterThanOrEqual(2);
    expect(histRes.body.data.reviews.length).toBe(1);

    // Learner cannot enroll in advanced course before completing prerequisite
    const blockedEnroll = await request(app)
      .post(`/api/v1/courses/${targetId}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});
    expect(blockedEnroll.status).toBe(403);
    expect(blockedEnroll.body.error.code).toBe("PREREQUISITE_NOT_MET");

    // Soft-delete prerequisite course
    const delRes = await request(app)
      .delete(`/api/v1/courses/${prereqId}`)
      .set("Authorization", `Bearer ${authorToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
  });

  it("covers attachments, signed file download, notifications, analytics, CSV import worker, and admin controls", async () => {
    const authorToken = await loginAs("author@test.local");
    const adminToken = await loginAs("admin@test.local");
    const instructorToken = await loginAs("instructor@test.local");
    const learnerToken = await loginAs("learner@test.local");

    // Course + Topic + Lesson + Attachment
    const cRes = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ slug: "ops-course", title: "Operations Course", description: "Analytics and CSV import test." });
    const courseId = cRes.body.data.id as string;

    await request(app)
      .post(`/api/v1/courses/${courseId}/staff`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ userId: ctx.instructor.id, role: "INSTRUCTOR", isPrimary: true });

    const tRes = await request(app)
      .post(`/api/v1/courses/${courseId}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Week 1" });
    const lRes = await request(app)
      .post(`/api/v1/topics/${tRes.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Intro Lesson", lessonType: "DOCUMENT", contentMarkdown: "Read docs" });
    const lessonId = lRes.body.data.id as string;

    const attRes = await request(app)
      .post(`/api/v1/lessons/${lessonId}/attachments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .attach("file", Buffer.from("Course syllabus PDF payload"), {
        filename: "syllabus.pdf",
        contentType: "application/pdf"
      });
    expect(attRes.status).toBe(201);
    const dlUrl = new URL(attRes.body.data.downloadUrl as string);
    const dlRes = await request(app).get(`${dlUrl.pathname}${dlUrl.search}`);
    expect(dlRes.status).toBe(200);

    const badDl = await request(app).get("/api/v1/integrations/files/download?token=forged");
    expect(badDl.status).toBe(401);

    await request(app)
      .post(`/api/v1/courses/${courseId}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});

    // CSV Validation & Worker persistence (LESSONS + QUESTIONS)
    const csvLessonsRes = await request(app)
      .post(`/api/v1/imports/courses/${courseId}/csv`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        importType: "LESSONS",
        csvContent: "topic_title,lesson_title,lesson_type,duration_seconds,sort_order\nWeek 2,Metrics Lab,TEXT,240,1\n"
      });
    expect(csvLessonsRes.status).toBe(202);

    const lessonImportWorkerResult = await processCsvImportJob({
      courseId,
      actorId: ctx.author.id,
      importType: "LESSONS",
      records: [
        { topicTitle: "Week 2", lessonTitle: "Metrics Lab", lessonType: "TEXT", durationSeconds: 240, sortOrder: 1 }
      ]
    });
    expect(lessonImportWorkerResult.importedCount).toBe(1);

    // Enroll learner and verify analytics + notifications + enrollments endpoints
    await request(app)
      .post(`/api/v1/courses/${courseId}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ cohortCode: "COHORT-TEST" });

    const myEnr = await request(app)
      .get("/api/v1/enrollments/me")
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(myEnr.status).toBe(200);
    expect(myEnr.body.data.length).toBe(1);

    const myProg = await request(app)
      .get("/api/v1/progress/me")
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(myProg.status).toBe(200);

    const courseRoster = await request(app)
      .get(`/api/v1/courses/${courseId}/enrollments`)
      .set("Authorization", `Bearer ${instructorToken}`);
    expect(courseRoster.status).toBe(200);
    expect(courseRoster.body.data.length).toBe(1);

    const courseAnalytics = await request(app)
      .get(`/api/v1/analytics/courses/${courseId}`)
      .set("Authorization", `Bearer ${instructorToken}`);
    expect(courseAnalytics.status).toBe(200);

    const learnerAnalytics = await request(app)
      .get(`/api/v1/analytics/learners/${ctx.learner.id}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(learnerAnalytics.status).toBe(200);

    const cohortAnalytics = await request(app)
      .get("/api/v1/analytics/cohorts/COHORT-TEST")
      .set("Authorization", `Bearer ${instructorToken}`);
    expect(cohortAnalytics.status).toBe(200);

    const atRisk = await request(app)
      .get("/api/v1/analytics/at-risk")
      .set("Authorization", `Bearer ${instructorToken}`);
    expect(atRisk.status).toBe(200);

    const summary = await request(app)
      .get("/api/v1/analytics/platform/summary")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.totalEnrollments).toBe(1);

    // Notifications read & read-all
    const notif = await prisma.notification.create({
      data: { userId: ctx.learner.id, type: "INFO", title: "Test Alert", body: "Body" }
    });
    const listNotif = await request(app)
      .get("/api/v1/notifications/me")
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(listNotif.status).toBe(200);
    expect(listNotif.body.data.unreadCount).toBe(1);

    const markRead = await request(app)
      .patch(`/api/v1/notifications/${notif.id}/read`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(markRead.status).toBe(200);

    const markAll = await request(app)
      .patch("/api/v1/notifications/read-all")
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(markAll.status).toBe(200);

    // Admin endpoints: roles, users, audit logs, jobs + retry, integrations status, health/metrics/openapi
    const rolesRes = await request(app)
      .get("/api/v1/roles")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(rolesRes.status).toBe(200);
    expect(rolesRes.body.data.length).toBe(5);

    const jobsRes = await request(app)
      .get("/api/v1/admin/jobs")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(jobsRes.status).toBe(200);
    expect(jobsRes.body.data.jobs.length).toBeGreaterThanOrEqual(1);

    const firstJobId = jobsRes.body.data.jobs[0].jobId as string;
    const retryRes = await request(app)
      .post(`/api/v1/admin/jobs/${encodeURIComponent(firstJobId)}/retry`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(retryRes.status).toBe(200);

    const auditRes = await request(app)
      .get("/api/v1/admin/audit-logs")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(auditRes.status).toBe(200);

    const intStatus = await request(app)
      .get("/api/v1/integrations/status")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(intStatus.status).toBe(200);

    // Suspending user revokes access
    const suspendRes = await request(app)
      .patch(`/api/v1/users/${ctx.learner2.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "SUSPENDED" });
    expect(suspendRes.status).toBe(200);
    const suspendedLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "learner2@test.local", password: "TestPass@123" });
    expect(suspendedLogin.status).toBe(401);

    // Observability & OpenAPI
    expect((await request(app).get("/api/v1/health")).status).toBe(200);
    expect((await request(app).get("/api/v1/metrics")).status).toBe(200);
    expect((await request(app).get("/api/v1/openapi.json")).body.openapi).toBe("3.1.0");
  });
});
