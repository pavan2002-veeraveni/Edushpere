import { RoleName } from "@prisma/client";
import bcrypt from "bcryptjs";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/prisma.js";

export async function resetAndSeedTestBase() {
  // Clean in reverse dependency order
  await prisma.$transaction([
    prisma.certificateVerification.deleteMany(),
    prisma.certificate.deleteMany(),
    prisma.certificateTemplate.deleteMany(),
    prisma.feedback.deleteMany(),
    prisma.grade.deleteMany(),
    prisma.rubricScore.deleteMany(),
    prisma.submissionFile.deleteMany(),
    prisma.assignmentSubmission.deleteMany(),
    prisma.rubricCriterion.deleteMany(),
    prisma.assignmentRubric.deleteMany(),
    prisma.assignment.deleteMany(),
    prisma.assessmentResult.deleteMany(),
    prisma.attemptAnswer.deleteMany(),
    prisma.assessmentAttempt.deleteMany(),
    prisma.assessmentQuestion.deleteMany(),
    prisma.questionOption.deleteMany(),
    prisma.question.deleteMany(),
    prisma.assessmentPolicy.deleteMany(),
    prisma.assessmentVersion.deleteMany(),
    prisma.assessment.deleteMany(),
    prisma.learningActivityLog.deleteMany(),
    prisma.lessonProgress.deleteMany(),
    prisma.courseProgress.deleteMany(),
    prisma.enrollment.deleteMany(),
    prisma.lessonAttachment.deleteMany(),
    prisma.lessonResource.deleteMany(),
    prisma.lesson.deleteMany(),
    prisma.topic.deleteMany(),
    prisma.coursePrerequisite.deleteMany(),
    prisma.contentReviewRecord.deleteMany(),
    prisma.courseChangeHistory.deleteMany(),
    prisma.courseVersion.deleteMany(),
    prisma.courseInstructor.deleteMany(),
    prisma.courseAuthor.deleteMany(),
    prisma.course.deleteMany(),
    prisma.courseCategory.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.notificationPreference.deleteMany(),
    prisma.webhookEvent.deleteMany(),
    prisma.backgroundJobRecord.deleteMany(),
    prisma.outboxEvent.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.passwordResetToken.deleteMany(),
    prisma.refreshToken.deleteMany(),
    prisma.userSession.deleteMany(),
    prisma.userRole.deleteMany(),
    prisma.rolePermission.deleteMany(),
    prisma.permission.deleteMany(),
    prisma.role.deleteMany(),
    prisma.user.deleteMany()
  ]);

  const roleMap = new Map<RoleName, string>();
  for (const r of Object.values(RoleName)) {
    const created = await prisma.role.create({
      data: { name: r, description: `${r} role` }
    });
    roleMap.set(r, created.id);
  }

  const hash = await bcrypt.hash("TestPass@123", Math.min(env.BCRYPT_ROUNDS, 6));
  const createUser = async (email: string, fullName: string, role: RoleName) => {
    const u = await prisma.user.create({
      data: { email, fullName, passwordHash: hash }
    });
    await prisma.userRole.create({
      data: { userId: u.id, roleId: roleMap.get(role)! }
    });
    return u;
  };

  const admin = await createUser("admin@test.local", "Admin User", RoleName.ADMIN);
  const instructor = await createUser("instructor@test.local", "Instructor User", RoleName.INSTRUCTOR);
  const author = await createUser("author@test.local", "Author User", RoleName.COURSE_AUTHOR);
  const assessor = await createUser("assessor@test.local", "Assessor User", RoleName.ASSESSOR);
  const learner = await createUser("learner@test.local", "Learner One", RoleName.LEARNER);
  const learner2 = await createUser("learner2@test.local", "Learner Two", RoleName.LEARNER);

  return { admin, instructor, author, assessor, learner, learner2, roleMap };
}
