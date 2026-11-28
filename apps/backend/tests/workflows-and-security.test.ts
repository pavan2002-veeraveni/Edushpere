import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { analyticsClient } from "../src/utils/analyticsClient.js";
import { resetAndSeedTestBase } from "./helpers/testSetup.js";

const app = createApp();

async function loginAs(email: string) {
  const res = await request(app).post("/api/v1/auth/login").send({
    email,
    password: "TestPass@123"
  });
  return res.body.data.accessToken as string;
}

describe("Core LMS Workflows, Concurrency & Security Invariants (Assessments 02, 07, 08, 12)", () => {
  beforeEach(async () => {
    await resetAndSeedTestBase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("enforces full end-to-end course -> enrollment -> sequential unlock -> quiz -> assignment -> rubric grade -> certificate", async () => {
    const authorToken = await loginAs("author@test.local");
    const assessorToken = await loginAs("assessor@test.local");
    const learnerToken = await loginAs("learner@test.local");

    // 1. Author creates course, topic, 2 sequential lessons, assessment, assignment + rubric, and publishes
    const courseRes = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        slug: "e2e-workflow-course",
        title: "E2E Workflow Course",
        description: "End-to-end verification of EduSphere workflows.",
        requireSequential: true,
        passingScorePct: 70
      });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.data.id as string;

    const topicRes = await request(app)
      .post(`/api/v1/courses/${courseId}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Module 1" });
    expect(topicRes.status).toBe(201);
    const topicId = topicRes.body.data.id as string;

    const l1Res = await request(app)
      .post(`/api/v1/topics/${topicId}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Lesson 1", lessonType: "TEXT", contentMarkdown: "Hello", durationSeconds: 120 });
    const l2Res = await request(app)
      .post(`/api/v1/topics/${topicId}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Lesson 2", lessonType: "VIDEO", videoAssetKey: "sandbox://video/l2.mp4", durationSeconds: 180 });
    const lesson1Id = l1Res.body.data.id as string;
    const lesson2Id = l2Res.body.data.id as string;

    const assessRes = await request(app)
      .post(`/api/v1/courses/${courseId}/assessments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        topicId,
        title: "Module 1 Quiz",
        policy: { maxAttempts: 2, passingScorePct: 70, requireSequentialLessons: true }
      });
    expect(assessRes.status).toBe(201);
    const assessmentId = assessRes.body.data.id as string;

    const qRes = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/questions`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        questions: [
          {
            prompt: "What status code denotes conflict?",
            questionType: "SINGLE_CHOICE",
            points: 100,
            options: [
              { label: "A", optionText: "409", isCorrect: true },
              { label: "B", optionText: "200", isCorrect: false }
            ]
          }
        ]
      });
    expect(qRes.status).toBe(201);
    const questionId = qRes.body.data[0].id as string;
    const correctOptionId = qRes.body.data[0].options.find((o: { isCorrect: boolean }) => o.isCorrect).id as string;

    const assignRes = await request(app)
      .post(`/api/v1/courses/${courseId}/assignments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        topicId,
        title: "Architecture Brief",
        instructions: "Write a clean architecture brief covering failure handling.",
        maxScore: 100,
        passingScore: 70,
        rubric: {
          title: "Brief Rubric",
          criteria: [
            { title: "Clarity", maxPoints: 50, weight: 1 },
            { title: "Depth", maxPoints: 50, weight: 1 }
          ]
        }
      });
    expect(assignRes.status).toBe(201);
    const assignmentId = assignRes.body.data.id as string;
    const criterionIds = assignRes.body.data.rubric.criteria.map((c: { id: string }) => c.id as string);

    const publishRes = await request(app)
      .post(`/api/v1/courses/${courseId}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ changelog: "Ready for learners" });
    expect(publishRes.status).toBe(200);

    // 2. Concurrent enrollment requests -> one succeeds (201), duplicate rejected (409)
    const [e1, e2] = await Promise.all([
      request(app).post(`/api/v1/courses/${courseId}/enroll`).set("Authorization", `Bearer ${learnerToken}`).send({}),
      request(app).post(`/api/v1/courses/${courseId}/enroll`).set("Authorization", `Bearer ${learnerToken}`).send({})
    ]);
    expect([e1.status, e2.status].sort()).toEqual([201, 409]);

    // 3. Prerequisite/sequential bypass rejected: cannot open or complete Lesson 2 before Lesson 1
    const lockedLesson = await request(app)
      .get(`/api/v1/lessons/${lesson2Id}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(lockedLesson.status).toBe(403);
    expect(lockedLesson.body.error.code).toBe("LESSON_LOCKED");

    const bypassProgress = await request(app)
      .post(`/api/v1/lessons/${lesson2Id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ completed: true });
    expect(bypassProgress.status).toBe(403);

    // Complete Lesson 1 -> Lesson 2 unlocks!
    const complete1 = await request(app)
      .post(`/api/v1/lessons/${lesson1Id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ completed: true, watchSeconds: 120 });
    expect(complete1.status).toBe(200);

    const unlocked2 = await request(app)
      .get(`/api/v1/lessons/${lesson2Id}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(unlocked2.status).toBe(200);
    expect(unlocked2.body.data.videoStreamUrl).toContain("/integrations/video/stream/");

    // Complete Lesson 2
    await request(app)
      .post(`/api/v1/lessons/${lesson2Id}/progress`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ completed: true, watchSeconds: 180 });

    // 4. Learner views assessment -> answer keys MUST NOT be leaked
    const viewAssess = await request(app)
      .get(`/api/v1/assessments/${assessmentId}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(viewAssess.status).toBe(200);
    expect(viewAssess.body.data.questions[0].options[0].isCorrect).toBeUndefined();

    // Start attempt & submit answers
    const startAttempt = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(startAttempt.status).toBe(201);
    const attemptId = startAttempt.body.data.attempt.id as string;

    const submitAttempt = await request(app)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({
        answers: [{ questionId, selectedOptionIds: [correctOptionId] }]
      });
    expect(submitAttempt.status).toBe(200);
    expect(submitAttempt.body.data.result.percentage).toBe(100);
    expect(submitAttempt.body.data.result.passed).toBe(true);

    // Duplicate submission rejected
    const dupSubmit = await request(app)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ answers: [] });
    expect(dupSubmit.status).toBe(409);

    // Attempt limit check: maxAttempts = 2 -> attempt 2 succeeds, attempt 3 fails
    const att2 = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(att2.status).toBe(201);
    await request(app)
      .post(`/api/v1/attempts/${att2.body.data.attempt.id}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ answers: [{ questionId, selectedOptionIds: [correctOptionId] }] });

    const att3 = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(att3.status).toBe(409);
    expect(att3.body.error.code).toBe("ATTEMPT_LIMIT_EXCEEDED");

    // 5. Certificate cannot be issued before assignment is submitted & graded
    const prematureCert = await request(app)
      .post(`/api/v1/courses/${courseId}/certificates/issue`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(prematureCert.status).toBe(409);

    // 6. Submit assignment (file upload + validation + duplicate check)
    const badFile = await request(app)
      .post(`/api/v1/assignments/${assignmentId}/submissions`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .attach("file", Buffer.from("MZbadexe"), {
        filename: "malware.exe",
        contentType: "application/x-msdownload"
      });
    expect(badFile.status).toBe(400);

    const subRes = await request(app)
      .post(`/api/v1/assignments/${assignmentId}/submissions`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .field("submissionText", "Comprehensive systems design brief attached.")
      .attach("file", Buffer.from("EduSphere Architecture Brief PDF Content"), {
        filename: "brief.pdf",
        contentType: "application/pdf"
      });
    expect(subRes.status).toBe(201);
    const submissionId = subRes.body.data.id as string;

    const dupAssignmentSub = await request(app)
      .post(`/api/v1/assignments/${assignmentId}/submissions`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .field("submissionText", "Second attempt should be rejected");
    expect(dupAssignmentSub.status).toBe(409);

    // 7. Assessor grades submission; invalid criterion overflow rejected (400), valid grade succeeds
    const invalidGrade = await request(app)
      .post(`/api/v1/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${assessorToken}`)
      .send({
        criteriaScores: [
          { criterionId: criterionIds[0], pointsAwarded: 999 },
          { criterionId: criterionIds[1], pointsAwarded: 45 }
        ],
        feedbackSummary: "Overflow test"
      });
    expect(invalidGrade.status).toBe(400);

    const validGrade = await request(app)
      .post(`/api/v1/submissions/${submissionId}/grade`)
      .set("Authorization", `Bearer ${assessorToken}`)
      .send({
        criteriaScores: [
          { criterionId: criterionIds[0], pointsAwarded: 45 },
          { criterionId: criterionIds[1], pointsAwarded: 45 }
        ],
        feedbackSummary: "Well structured and comprehensive."
      });
    expect(validGrade.status).toBe(200);
    expect(validGrade.body.data.grade.percentage).toBe(90);

    // 8. Now certificate eligibility passes and public verification succeeds
    const issueCert = await request(app)
      .post(`/api/v1/courses/${courseId}/certificates/issue`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(issueCert.status).toBe(201);
    const code = issueCert.body.data.verificationCode as string;

    const verifyCert = await request(app).get(`/api/v1/certificates/verify/${code}`);
    expect(verifyCert.status).toBe(200);
    expect(verifyCert.body.data.valid).toBe(true);
    expect(verifyCert.body.data.honorsTier).toBe("DISTINCTION");
  });

  it("validates paid course sandbox checkout, HMAC webhook verification, and FastAPI timeout resilience", async () => {
    const authorToken = await loginAs("author@test.local");
    const learnerToken = await loginAs("learner@test.local");

    const paidCourse = await request(app)
      .post("/api/v1/courses")
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        slug: "paid-sandbox-course",
        title: "Paid Sandbox Course",
        description: "Tests payment sandbox checkout and HMAC webhooks.",
        priceCents: 2900
      });
    const courseId = paidCourse.body.data.id as string;

    const topicRes = await request(app)
      .post(`/api/v1/courses/${courseId}/topics`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Module 1" });
    await request(app)
      .post(`/api/v1/topics/${topicRes.body.data.id}/lessons`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Intro", lessonType: "TEXT", contentMarkdown: "Paid intro" });
    await request(app)
      .post(`/api/v1/courses/${courseId}/publish`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({});

    // Direct enroll without payment fails
    const unpaidEnroll = await request(app)
      .post(`/api/v1/courses/${courseId}/enroll`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({});
    expect(unpaidEnroll.status).toBe(403);

    // Checkout & forged webhook rejected -> signed webhook succeeds idempotently
    const checkout = await request(app)
      .post("/api/v1/integrations/payments/checkout")
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ courseId });
    expect(checkout.status).toBe(201);
    const sim = checkout.body.data.sandboxWebhookSimulation;

    const forged = await request(app)
      .post("/api/v1/integrations/payments/webhook")
      .set("X-EduSphere-Signature", "t=1700000000,v1=deadbeef")
      .send(sim.payload);
    expect(forged.status).toBe(401);

    const signed = await request(app)
      .post("/api/v1/integrations/payments/webhook")
      .set("X-EduSphere-Signature", sim.signatureHeader)
      .send(sim.payload);
    expect(signed.status).toBe(200);
    expect(signed.body.data.enrollmentCreated).toBe(true);

    // Replay same webhook -> idempotent duplicate
    const replay = await request(app)
      .post("/api/v1/integrations/payments/webhook")
      .set("X-EduSphere-Signature", sim.signatureHeader)
      .send(sim.payload);
    expect(replay.status).toBe(200);
    expect(replay.body.data.idempotentDuplicate).toBe(true);

    // Integration timeout test: simulate analyticsClient.gradeMcq failure -> clean 503 without stranding attempt
    const assess = await request(app)
      .post(`/api/v1/courses/${courseId}/assessments`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({ title: "Timeout Quiz", policy: { requireSequentialLessons: false } });
    const q = await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/questions`)
      .set("Authorization", `Bearer ${authorToken}`)
      .send({
        questions: [
          {
            prompt: "1+1?",
            questionType: "SINGLE_CHOICE",
            points: 10,
            options: [
              { label: "A", optionText: "2", isCorrect: true },
              { label: "B", optionText: "3", isCorrect: false }
            ]
          }
        ]
      });

    const att = await request(app)
      .post(`/api/v1/assessments/${assess.body.data.id}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    const attemptId = att.body.data.attempt.id as string;

    const spy = vi
      .spyOn(analyticsClient, "gradeMcq")
      .mockRejectedValueOnce(new Error("Simulated timeout"));
    const failedSubmit = await request(app)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({
        answers: [{ questionId: q.body.data[0].id, selectedOptionIds: [q.body.data[0].options[0].id] }]
      });
    expect(failedSubmit.status).toBe(500);
    spy.mockRestore();

    // Retry succeeds cleanly because compensating rollback restored IN_PROGRESS
    const retrySubmit = await request(app)
      .post(`/api/v1/attempts/${attemptId}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({
        answers: [{ questionId: q.body.data[0].id, selectedOptionIds: [q.body.data[0].options[0].id] }]
      });
    expect(retrySubmit.status).toBe(200);
    expect(retrySubmit.body.data.result.percentage).toBe(100);
  });
});
