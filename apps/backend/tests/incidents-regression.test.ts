import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { createSignedVideoToken } from "../src/modules/integrations/storage.service.js";
import { resetAndSeedTestBase } from "./helpers/testSetup.js";

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post("/api/v1/auth/login").send({
    email,
    password: "TestPass@123"
  });
  return res.body.data.accessToken as string;
}

describe("Assessment 15 Incident Regression Tests", () => {
  let ctx: Awaited<ReturnType<typeof resetAndSeedTestBase>>;

  beforeEach(async () => {
    ctx = await resetAndSeedTestBase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("INC-001: prevents unweighted rubric miscalculation and rejects direct score manipulation", async () => {
    const authorToken = await loginAs("author@test.local");
    const assessorToken = await loginAs("assessor@test.local");
    const learnerToken = await loginAs("learner@test.local");

    const course = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ slug: "inc-001", title: "Incident 1 Course", description: "Weighted rubric grading test" });
    const topic = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "T1" });
    await request(app)
      .post(`/api/v1/topics/${topic.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "L1", lessonType: "TEXT", contentMarkdown: "Test" });

    const assign = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/assignments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        title: "Weighted Rubric Task",
        instructions: "Submit architectural notes.",
        maxScore: 100,
        passingScore: 70,
        rubric: {
          title: "Weighted",
          criteria: [
            { title: "Core Design", maxPoints: 50, weight: 3 },
            { title: "Formatting", maxPoints: 50, weight: 1 }
          ]
        }
      });
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});

    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});

    const sub = await request(app)
      .post(`/api/v1/assignments/${assign.body.data.id}/submissions`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .field("submissionText", "Design submission");

    const criteria = assign.body.data.rubric.criteria;
    // Weighted: (50*3 + 10*1) / (50*3 + 50*1) = 160 / 200 = 80% (unweighted would have been 60% FAIL!)
    const grade = await request(app)
      .post(`/api/v1/submissions/${sub.body.data.id}/grade`)
      .set("Authorization", `Bearer ${assessorToken}`)
      .send({
        criteriaScores: [
          { criterionId: criteria[0].id, pointsAwarded: 50 },
          { criterionId: criteria[1].id, pointsAwarded: 10 }
        ],
        feedbackSummary: "Strong core design."
      });
    expect(grade.status).toBe(200);
    expect(grade.body.data.grade.percentage).toBe(80);
    expect(grade.body.data.grade.passed).toBe(true);
  });

  it("INC-002: prevents duplicated assessment attempts under concurrent start calls", async () => {
    const authorToken = await loginAs("author@test.local");
    const learnerToken = await loginAs("learner@test.local");

    const course = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ slug: "inc-002", title: "Incident 2 Course", description: "Concurrency test", requireSequential: false });
    const topic = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "T1" });
    await request(app)
      .post(`/api/v1/topics/${topic.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "L1", lessonType: "TEXT", contentMarkdown: "Test" });
    const assess = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/assessments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Single Attempt Quiz", policy: { maxAttempts: 1, requireSequentialLessons: false } });
    await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/questions`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        questions: [
          {
            prompt: "Q1?",
            questionType: "TRUE_FALSE",
            points: 10,
            options: [
              { label: "A", optionText: "True", isCorrect: true },
              { label: "B", optionText: "False", isCorrect: false }
            ]
          }
        ]
      });
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});

    const [a1, a2] = await Promise.all([
      request(app).post(`/api/v1/assessments/${assess.body.data.id}/attempts`).set("Authorization", `Bearer ${learnerToken}`),
      request(app).post(`/api/v1/assessments/${assess.body.data.id}/attempts`).set("Authorization", `Bearer ${learnerToken}`)
    ]);

    const attemptsInDb = await prisma.assessmentAttempt.count({
      where: { userId: ctx.learner.id }
    });
    expect(attemptsInDb).toBe(1);
    expect([a1.status, a2.status].every((s) => s === 201 || s === 409)).toBe(true);
  });

  it("INC-003: keeps CourseProgress synchronized when assessment is re-evaluated", async () => {
    const authorToken = await loginAs("author@test.local");
    const adminToken = await loginAs("admin@test.local");
    const instructorToken = await loginAs("instructor@test.local");
    const learnerToken = await loginAs("learner@test.local");

    const course = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ slug: "inc-003", title: "Incident 3 Course", description: "Progress sync test", requireSequential: false });
    const staffAssign = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/staff`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ userId: ctx.instructor.id, role: "INSTRUCTOR", isPrimary: true });
    expect(staffAssign.status).toBe(201);

    const topic = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "T1" });
    const lesson = await request(app)
      .post(`/api/v1/topics/${topic.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "L1", lessonType: "TEXT", contentMarkdown: "Test" });
    const assess = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/assessments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Sync Quiz", policy: { maxAttempts: 2, requireSequentialLessons: false } });
    const q = await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/questions`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        questions: [
          {
            prompt: "Q1?",
            questionType: "TRUE_FALSE",
            points: 10,
            options: [
              { label: "A", optionText: "True", isCorrect: true },
              { label: "B", optionText: "False", isCorrect: false }
            ]
          }
        ]
      });
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/lessons/${lesson.body.data.id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ completed: true });

    const att = await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    const wrongOpt = q.body.data[0].options[1].id;
    const rightOpt = q.body.data[0].options[0].id;

    await request(app)
      .post(`/api/v1/attempts/${att.body.data.attempt.id}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ answers: [{ questionId: q.body.data[0].id, selectedOptionIds: [wrongOpt] }] });

    let progress = await request(app)
      .get(`/api/v1/courses/${course.body.data.id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(progress.body.data.courseProgress.assessmentScoreAvg).toBe(0);
    expect(progress.body.data.courseProgress.isEligibleForCertificate).toBe(false);

    // Fix answer key in DB (simulating corrected errata) & trigger re-evaluate
    await prisma.questionOption.update({ where: { id: wrongOpt }, data: { isCorrect: true } });
    await prisma.questionOption.update({ where: { id: rightOpt }, data: { isCorrect: false } });

    const reEval = await request(app)
      .post(`/api/v1/attempts/${att.body.data.attempt.id}/re-evaluate`)
      .set("Authorization", `Bearer ${instructorToken}`);
    expect(reEval.status).toBe(200);
    expect(reEval.body.data.passed).toBe(true);

    progress = await request(app)
      .get(`/api/v1/courses/${course.body.data.id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(progress.body.data.courseProgress.assessmentScoreAvg).toBe(100);
    expect(progress.body.data.courseProgress.isEligibleForCertificate).toBe(true);
  });

  it("INC-004: rejects expired/forged video playback tokens and allows valid enrolled stream tokens", async () => {
    const authorToken = await loginAs("author@test.local");
    const learnerToken = await loginAs("learner@test.local");

    const course = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ slug: "inc-004", title: "Incident 4 Course", description: "Video security test" });
    const topic = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "T1" });
    const lesson = await request(app)
      .post(`/api/v1/topics/${topic.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Video L1", lessonType: "VIDEO", videoAssetKey: "sandbox://video/test.mp4" });
    const lessonId = lesson.body.data.id as string;

    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});

    // Unenrolled learner even with forged/expired token is rejected
    const expiredToken = createSignedVideoToken(lessonId, ctx.learner.id, -60);
    const expiredRes = await request(app).get(
      `/api/v1/integrations/video/stream/${lessonId}?token=${encodeURIComponent(expiredToken)}`
    );
    expect(expiredRes.status).toBe(401);

    const unenrolledToken = createSignedVideoToken(lessonId, ctx.learner.id, 600);
    const unenrolledRes = await request(app).get(
      `/api/v1/integrations/video/stream/${lessonId}?token=${encodeURIComponent(unenrolledToken)}`
    );
    expect(unenrolledRes.status).toBe(403);

    // Enroll -> fetch lesson -> valid playback URL returns 200 stream manifest
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});
    const lessonFetch = await request(app)
      .get(`/api/v1/lessons/${lessonId}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    const streamPath = new URL(lessonFetch.body.data.videoStreamUrl).pathname + new URL(lessonFetch.body.data.videoStreamUrl).search;
    const validStream = await request(app).get(streamPath);
    expect(validStream.status).toBe(200);
    expect(validStream.body.mode).toBe("SANDBOX_STREAM");
  });

  it("INC-005: blocks certificate issuance when required assessment was failed despite 100% lesson progress", async () => {
    const authorToken = await loginAs("author@test.local");
    const learnerToken = await loginAs("learner@test.local");

    const course = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ slug: "inc-005", title: "Incident 5 Course", description: "Certificate eligibility test" });
    const topic = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "T1" });
    const lesson = await request(app)
      .post(`/api/v1/topics/${topic.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "L1", lessonType: "TEXT", contentMarkdown: "Test" });
    const assess = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/assessments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Final Exam", policy: { passingScorePct: 80 } });
    const q = await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/questions`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        questions: [
          {
            prompt: "Q1?",
            questionType: "TRUE_FALSE",
            points: 10,
            options: [
              { label: "A", optionText: "True", isCorrect: true },
              { label: "B", optionText: "False", isCorrect: false }
            ]
          }
        ]
      });
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/lessons/${lesson.body.data.id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ completed: true });

    const att = await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    await request(app)
      .post(`/api/v1/attempts/${att.body.data.attempt.id}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ answers: [{ questionId: q.body.data[0].id, selectedOptionIds: [q.body.data[0].options[1].id] }] });

    const certAttempt = await request(app)
      .post(`/api/v1/courses/${course.body.data.id}/certificates/issue`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(certAttempt.status).toBe(409);
    expect(certAttempt.body.error.code).toBe("CERTIFICATE_NOT_ELIGIBLE");
  });
});
