import {
  AttemptStatus,
  CourseLevel,
  CourseStatus,
  EnrollmentStatus,
  GradeSourceType,
  IntegrationMode,
  LessonType,
  ProgressStatus,
  QuestionType,
  RoleName,
  SubmissionStatus
} from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "../src/database/prisma.js";

const PERMISSIONS: Array<{ code: string; description: string; roles: RoleName[] }> = [
  { code: "course:read", description: "Read published or authorized courses", roles: ["LEARNER", "INSTRUCTOR", "COURSE_AUTHOR", "ASSESSOR", "ADMIN"] },
  { code: "course:create", description: "Create and edit course content", roles: ["INSTRUCTOR", "COURSE_AUTHOR", "ADMIN"] },
  { code: "course:publish", description: "Publish course versions", roles: ["INSTRUCTOR", "COURSE_AUTHOR", "ADMIN"] },
  { code: "enrollment:self", description: "Enroll in courses and track progress", roles: ["LEARNER", "ADMIN"] },
  { code: "attempt:submit", description: "Take and submit assessments", roles: ["LEARNER", "ADMIN"] },
  { code: "submission:create", description: "Submit assignment artifacts", roles: ["LEARNER", "ADMIN"] },
  { code: "grade:write", description: "Evaluate submissions and assign rubric scores", roles: ["ASSESSOR", "INSTRUCTOR", "ADMIN"] },
  { code: "analytics:read", description: "Inspect course, cohort, and at-risk analytics", roles: ["INSTRUCTOR", "ADMIN"] },
  { code: "certificate:issue", description: "Trigger server-side certificate issuance", roles: ["LEARNER", "ADMIN"] },
  { code: "user:manage", description: "Manage users, roles, and platform audit logs", roles: ["ADMIN"] }
];

async function main() {
  console.log("Seeding EduSphere PostgreSQL database...");

  // 1. Roles & Permissions
  const roleMap = new Map<RoleName, string>();
  for (const roleName of Object.values(RoleName)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      create: { name: roleName, description: `${roleName} portal role` },
      update: {}
    });
    roleMap.set(roleName, role.id);
  }

  for (const permDef of PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: permDef.code },
      create: { code: permDef.code, description: permDef.description },
      update: { description: permDef.description }
    });
    for (const rName of permDef.roles) {
      const roleId = roleMap.get(rName)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId: perm.id } },
        create: { roleId, permissionId: perm.id },
        update: {}
      });
    }
  }

  // 2. Demo Users (Password for all demo accounts: EduSphere@2026)
  const passwordHash = await bcrypt.hash("EduSphere@2026", 10);
  const usersSpec: Array<{ email: string; fullName: string; role: RoleName; bio: string }> = [
    { email: "admin@edusphere.local", fullName: "Dr. Elena Vance", role: RoleName.ADMIN, bio: "Platform Administrator & Academic Governance Lead" },
    { email: "instructor@edusphere.local", fullName: "Prof. Marcus Sterling", role: RoleName.INSTRUCTOR, bio: "Principal Systems Engineering Instructor" },
    { email: "author@edusphere.local", fullName: "Priya Nair", role: RoleName.COURSE_AUTHOR, bio: "Lead Curriculum Architect" },
    { email: "assessor@edusphere.local", fullName: "David Chen", role: RoleName.ASSESSOR, bio: "Senior Assessment & Rubric Evaluator" },
    { email: "learner@edusphere.local", fullName: "Maya Lin", role: RoleName.LEARNER, bio: "Full-Stack Software Engineer" },
    { email: "learner2@edusphere.local", fullName: "Jordan Brooks", role: RoleName.LEARNER, bio: "Cloud Platform Associate" }
  ];

  const userMap = new Map<string, string>();
  for (const spec of usersSpec) {
    const user = await prisma.user.upsert({
      where: { email: spec.email },
      create: {
        email: spec.email,
        fullName: spec.fullName,
        passwordHash,
        bio: spec.bio
      },
      update: { fullName: spec.fullName, bio: spec.bio }
    });
    userMap.set(spec.email, user.id);

    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: roleMap.get(spec.role)! } },
      create: { userId: user.id, roleId: roleMap.get(spec.role)! },
      update: {}
    });
    await prisma.notificationPreference.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {}
    });
  }

  const instructorId = userMap.get("instructor@edusphere.local")!;
  const authorId = userMap.get("author@edusphere.local")!;
  const assessorId = userMap.get("assessor@edusphere.local")!;
  const learner1Id = userMap.get("learner@edusphere.local")!;
  const learner2Id = userMap.get("learner2@edusphere.local")!;

  // 3. Categories & Certificate Template & Integration Configs
  const catSystems = await prisma.courseCategory.upsert({
    where: { slug: "software-architecture" },
    create: { slug: "software-architecture", name: "Software Architecture", description: "Distributed systems, TypeScript, and API design" },
    update: {}
  });
  const catCloud = await prisma.courseCategory.upsert({
    where: { slug: "cloud-devops" },
    create: { slug: "cloud-devops", name: "Cloud & DevOps", description: "Containers, Kubernetes, CI/CD, and observability" },
    update: {}
  });
  const catAi = await prisma.courseCategory.upsert({
    where: { slug: "ai-engineering" },
    create: { slug: "ai-engineering", name: "AI Engineering", description: "LLM systems, evaluation, and retrieval pipelines" },
    update: {}
  });

  const certTemplate = await prisma.certificateTemplate.upsert({
    where: { code: "EDUSPHERE_DEFAULT" },
    create: {
      code: "EDUSPHERE_DEFAULT",
      name: "EduSphere Academic Distinction",
      isDefault: true,
      layoutJson: { borderColor: "#1E3A8A", accentColor: "#D97706", issuer: "EduSphere Institute" }
    },
    update: {}
  });

  for (const cfg of [
    { provider: "OBJECT_STORAGE", mode: IntegrationMode.SANDBOX, configJson: { driver: "local-signed-hmac", maxFileMb: 10 } },
    { provider: "VIDEO_STREAMING", mode: IntegrationMode.SANDBOX, configJson: { driver: "signed-playback-manifest", tokenTtlSec: 1800 } },
    { provider: "EMAIL_CALENDAR", mode: IntegrationMode.SANDBOX, configJson: { driver: "sandbox-json-ics", icsEnabled: true } },
    { provider: "PAYMENT_SANDBOX", mode: IntegrationMode.SANDBOX, configJson: { driver: "hmac-sha256-webhook", currency: "USD" } }
  ]) {
    await prisma.integrationConfig.upsert({
      where: { provider: cfg.provider },
      create: cfg,
      update: cfg
    });
  }

  // Skip duplicating courses if already seeded
  const existingCourse1 = await prisma.course.findUnique({ where: { slug: "typescript-systems-architecture" } });
  if (existingCourse1) {
    console.log("Demo courses already seeded; skipping duplicate course seed.");
    return;
  }

  // 4. Course 1 (Completed by learner1 with issued Certificate)
  const course1 = await prisma.course.create({
    data: {
      slug: "typescript-systems-architecture",
      title: "TypeScript & Distributed Systems Architecture",
      subtitle: "Build resilient Node.js, PostgreSQL, and Redis microservices with strong guarantees",
      description:
        "Master transactional consistency, idempotent API design, RBAC authorization, and distributed event-driven workflows in production TypeScript.",
      categoryId: catSystems.id,
      createdById: authorId,
      level: CourseLevel.INTERMEDIATE,
      priceCents: 0,
      status: CourseStatus.PUBLISHED,
      requireSequential: true,
      passingScorePct: 70,
      estimatedHours: 8,
      publishedAt: new Date()
    }
  });

  await prisma.courseAuthor.create({ data: { courseId: course1.id, userId: authorId, canPublish: true } });
  await prisma.courseInstructor.create({ data: { courseId: course1.id, userId: instructorId, isPrimary: true } });

  const c1Topic1 = await prisma.topic.create({
    data: { courseId: course1.id, title: "Module 1: Transactional Foundations", sortOrder: 1 }
  });
  const c1Topic2 = await prisma.topic.create({
    data: { courseId: course1.id, title: "Module 2: Event-Driven Resilience", sortOrder: 2 }
  });

  const c1Lessons = await Promise.all([
    prisma.lesson.create({
      data: {
        topicId: c1Topic1.id,
        title: "ACID Transactions & Isolation Levels",
        lessonType: LessonType.VIDEO,
        videoAssetKey: "sandbox://video/acid-transactions.mp4",
        contentMarkdown: "# ACID Transactions\n\nUnderstand **Serializable** vs **Read Committed** isolation in PostgreSQL to eliminate race conditions.",
        durationSeconds: 420,
        sortOrder: 1,
        isPreview: true
      }
    }),
    prisma.lesson.create({
      data: {
        topicId: c1Topic1.id,
        title: "Idempotency Keys & Concurrency Locks",
        lessonType: LessonType.TEXT,
        contentMarkdown: "# Idempotency Keys\n\nPrevent duplicate mutations using unique constraints and atomic conditional updates.",
        durationSeconds: 360,
        sortOrder: 2
      }
    }),
    prisma.lesson.create({
      data: {
        topicId: c1Topic2.id,
        title: "Transactional Outbox Pattern",
        lessonType: LessonType.DOCUMENT,
        contentMarkdown: "# Transactional Outbox\n\nPublish domain events reliably alongside PostgreSQL commits and dispatch them via BullMQ.",
        durationSeconds: 480,
        sortOrder: 1
      }
    })
  ]);

  // Course 1 Assessment
  const c1Assess = await prisma.assessment.create({
    data: {
      courseId: course1.id,
      topicId: c1Topic2.id,
      title: "Distributed Systems Mastery Quiz",
      description: "Validate transactional isolation, outbox reliability, and concurrency control.",
      isRequired: true
    }
  });
  const c1AssessVer = await prisma.assessmentVersion.create({
    data: {
      assessmentId: c1Assess.id,
      versionNumber: 1,
      title: c1Assess.title,
      instructions: "Select the best answer(s) for each architectural scenario.",
      isPublished: true,
      createdById: authorId
    }
  });
  await prisma.assessment.update({ where: { id: c1Assess.id }, data: { activeVersionId: c1AssessVer.id } });
  await prisma.assessmentPolicy.create({
    data: {
      assessmentId: c1Assess.id,
      maxAttempts: 3,
      timeLimitMinutes: 30,
      passingScorePct: 70,
      requireSequentialLessons: true
    }
  });

  const q1 = await prisma.question.create({
    data: {
      courseId: course1.id,
      prompt: "Which pattern guarantees database state and queued events never drift apart?",
      questionType: QuestionType.SINGLE_CHOICE,
      points: 50,
      explanation: "The Transactional Outbox commits the event row inside the same DB transaction.",
      options: {
        create: [
          { label: "A", optionText: "Transactional Outbox Pattern", isCorrect: true, sortOrder: 1 },
          { label: "B", optionText: "Fire-and-forget HTTP POST", isCorrect: false, sortOrder: 2 },
          { label: "C", optionText: "Client-side localStorage queue", isCorrect: false, sortOrder: 3 }
        ]
      }
    },
    include: { options: true }
  });
  const q2 = await prisma.question.create({
    data: {
      courseId: course1.id,
      prompt: "PostgreSQL unique constraints enforce uniqueness even under concurrent inserts.",
      questionType: QuestionType.TRUE_FALSE,
      points: 50,
      explanation: "Database-level unique indexes prevent race condition duplicates.",
      options: {
        create: [
          { label: "A", optionText: "True", isCorrect: true, sortOrder: 1 },
          { label: "B", optionText: "False", isCorrect: false, sortOrder: 2 }
        ]
      }
    },
    include: { options: true }
  });
  await prisma.assessmentQuestion.createMany({
    data: [
      { assessmentVersionId: c1AssessVer.id, questionId: q1.id, sortOrder: 1 },
      { assessmentVersionId: c1AssessVer.id, questionId: q2.id, sortOrder: 2 }
    ]
  });

  // Course 1 Assignment + Rubric
  const c1Assign = await prisma.assignment.create({
    data: {
      courseId: course1.id,
      topicId: c1Topic2.id,
      title: "Event-Driven Order Service Design",
      instructions: "Submit an architectural brief detailing idempotency keys, outbox schema, and retry backoff.",
      maxScore: 100,
      passingScore: 70,
      isRequired: true
    }
  });
  const c1Rubric = await prisma.assignmentRubric.create({
    data: {
      assignmentId: c1Assign.id,
      title: "Systems Design Rubric",
      totalMaxPoints: 100,
      passingPoints: 70,
      criteria: {
        create: [
          { title: "Consistency & Idempotency", description: "Database invariants and race protection", maxPoints: 50, weight: 1, sortOrder: 1 },
          { title: "Observability & Retries", description: "Structured logging, DLQ, and backoff", maxPoints: 50, weight: 1, sortOrder: 2 }
        ]
      }
    },
    include: { criteria: { orderBy: { sortOrder: "asc" } } }
  });

  await prisma.courseVersion.create({
    data: {
      courseId: course1.id,
      versionNumber: 1,
      status: "PUBLISHED",
      changelog: "Initial published release",
      snapshotJson: { title: course1.title },
      createdById: authorId,
      publishedAt: new Date()
    }
  });

  // Enroll Learner 1 in Course 1 -> Completed + Certificate Issued
  const enr1 = await prisma.enrollment.create({
    data: {
      userId: learner1Id,
      courseId: course1.id,
      cohortCode: "COHORT-2026-Q4",
      status: EnrollmentStatus.COMPLETED,
      completedAt: new Date()
    }
  });
  for (const lesson of c1Lessons) {
    await prisma.lessonProgress.create({
      data: {
        enrollmentId: enr1.id,
        lessonId: lesson.id,
        status: ProgressStatus.COMPLETED,
        watchSeconds: lesson.durationSeconds,
        completionPct: 100,
        completedAt: new Date()
      }
    });
  }
  const att1 = await prisma.assessmentAttempt.create({
    data: {
      assessmentVersionId: c1AssessVer.id,
      enrollmentId: enr1.id,
      userId: learner1Id,
      attemptNumber: 1,
      status: AttemptStatus.GRADED,
      submittedAt: new Date()
    }
  });
  const res1 = await prisma.assessmentResult.create({
    data: {
      attemptId: att1.id,
      rawScore: 100,
      maxScore: 100,
      percentage: 100,
      passed: true
    }
  });
  await prisma.grade.create({
    data: {
      enrollmentId: enr1.id,
      userId: learner1Id,
      courseId: course1.id,
      sourceType: GradeSourceType.ASSESSMENT,
      assessmentResultId: res1.id,
      score: 100,
      maxScore: 100,
      percentage: 100,
      passed: true
    }
  });
  const sub1 = await prisma.assignmentSubmission.create({
    data: {
      assignmentId: c1Assign.id,
      enrollmentId: enr1.id,
      userId: learner1Id,
      assignedAssessorId: assessorId,
      attemptNumber: 1,
      submissionText: "Implemented PostgreSQL Serializable transaction with unique idempotency key and BullMQ exponential backoff.",
      status: SubmissionStatus.GRADED
    }
  });
  await prisma.rubricScore.createMany({
    data: [
      { submissionId: sub1.id, criterionId: c1Rubric.criteria[0]!.id, pointsAwarded: 46, scoredById: assessorId, comment: "Strong isolation invariants." },
      { submissionId: sub1.id, criterionId: c1Rubric.criteria[1]!.id, pointsAwarded: 45, scoredById: assessorId, comment: "Clear DLQ strategy." }
    ]
  });
  await prisma.grade.create({
    data: {
      enrollmentId: enr1.id,
      userId: learner1Id,
      courseId: course1.id,
      sourceType: GradeSourceType.ASSIGNMENT,
      submissionId: sub1.id,
      score: 91,
      maxScore: 100,
      percentage: 91,
      passed: true,
      gradedById: assessorId
    }
  });
  await prisma.feedback.create({
    data: {
      submissionId: sub1.id,
      authorId: assessorId,
      summary: "Excellent architecture specification with thorough race-condition analysis.",
      strengths: "Transactional outbox and deterministic retry keys.",
      improvements: "Add alert threshold metrics for dead-letter growth."
    }
  });
  await prisma.courseProgress.create({
    data: {
      enrollmentId: enr1.id,
      completedLessons: 3,
      totalRequiredLessons: 3,
      progressPct: 100,
      assessmentScoreAvg: 100,
      assignmentScoreAvg: 91,
      isEligibleForCertificate: true,
      lastActivityAt: new Date()
    }
  });
  await prisma.certificate.create({
    data: {
      userId: learner1Id,
      courseId: course1.id,
      enrollmentId: enr1.id,
      templateId: certTemplate.id,
      verificationCode: "EDU-2026-DEMO000001",
      finalScorePct: 95.5,
      honorsTier: "DISTINCTION",
      payloadJson: {
        recipientName: "Maya Lin",
        courseTitle: course1.title,
        verificationCode: "EDU-2026-DEMO000001",
        honorsTier: "DISTINCTION"
      }
    }
  });

  // 5. Course 2 (Prerequisite: Course 1; Active for Learner 1, At-Risk + Pending Grading for Learner 2)
  const course2 = await prisma.course.create({
    data: {
      slug: "cloud-native-containers",
      title: "Cloud-Native Containers & Kubernetes",
      subtitle: "Production containerization, health probes, reverse proxies, and CI/CD pipelines",
      description:
        "Design multi-stage Docker images, isolated private database networks, zero-downtime Nginx reverse proxies, and automated GitHub Actions pipelines.",
      categoryId: catCloud.id,
      createdById: authorId,
      level: CourseLevel.ADVANCED,
      priceCents: 0,
      status: CourseStatus.PUBLISHED,
      requireSequential: true,
      passingScorePct: 70,
      estimatedHours: 10,
      publishedAt: new Date()
    }
  });
  await prisma.courseAuthor.create({ data: { courseId: course2.id, userId: authorId, canPublish: true } });
  await prisma.courseInstructor.create({ data: { courseId: course2.id, userId: instructorId, isPrimary: true } });
  await prisma.coursePrerequisite.create({
    data: { courseId: course2.id, prerequisiteCourseId: course1.id, minScorePct: 70 }
  });

  const c2Topic1 = await prisma.topic.create({
    data: { courseId: course2.id, title: "Module 1: Multi-Stage Dockerfiles", sortOrder: 1 }
  });
  const c2Topic2 = await prisma.topic.create({
    data: { courseId: course2.id, title: "Module 2: Networking & Health Probes", sortOrder: 2 }
  });

  const c2Lessons = await Promise.all([
    prisma.lesson.create({
      data: {
        topicId: c2Topic1.id,
        title: "Non-Root Containers & Layer Caching",
        lessonType: LessonType.VIDEO,
        videoAssetKey: "sandbox://video/docker-layers.mp4",
        contentMarkdown: "# Multi-Stage Builds\n\nKeep runtime images minimal and run processes under non-root UIDs.",
        durationSeconds: 360,
        sortOrder: 1,
        isPreview: true
      }
    }),
    prisma.lesson.create({
      data: {
        topicId: c2Topic1.id,
        title: "Compose Internal Networks & Volumes",
        lessonType: LessonType.TEXT,
        contentMarkdown: "# Network Segmentation\n\nNever publish PostgreSQL ports on public host interfaces.",
        durationSeconds: 300,
        sortOrder: 2
      }
    }),
    prisma.lesson.create({
      data: {
        topicId: c2Topic2.id,
        title: "Readiness vs Liveness Probes",
        lessonType: LessonType.DOCUMENT,
        contentMarkdown: "# Health Checks\n\nSeparate lightweight `/health` probes from `/ready` dependency checks.",
        durationSeconds: 300,
        sortOrder: 1
      }
    }),
    prisma.lesson.create({
      data: {
        topicId: c2Topic2.id,
        title: "Automated Backup & Restore Drills",
        lessonType: LessonType.TEXT,
        contentMarkdown: "# Disaster Recovery\n\nVerify `pg_dump` backups by regularly executing `pg_restore` into an isolated DB.",
        durationSeconds: 360,
        sortOrder: 2
      }
    })
  ]);

  const c2Assess = await prisma.assessment.create({
    data: {
      courseId: course2.id,
      topicId: c2Topic1.id,
      title: "Container Security Checkpoint",
      description: "Assess understanding of container isolation and health probes.",
      isRequired: true
    }
  });
  const c2AssessVer = await prisma.assessmentVersion.create({
    data: {
      assessmentId: c2Assess.id,
      versionNumber: 1,
      title: c2Assess.title,
      instructions: "Complete within 20 minutes. Passing score: 70%.",
      isPublished: true,
      createdById: authorId
    }
  });
  await prisma.assessment.update({ where: { id: c2Assess.id }, data: { activeVersionId: c2AssessVer.id } });
  await prisma.assessmentPolicy.create({
    data: {
      assessmentId: c2Assess.id,
      maxAttempts: 3,
      timeLimitMinutes: 20,
      passingScorePct: 70,
      requireSequentialLessons: true
    }
  });

  const c2q1 = await prisma.question.create({
    data: {
      courseId: course2.id,
      prompt: "Why should PostgreSQL stay on an internal Docker network without public port mapping in production?",
      questionType: QuestionType.SINGLE_CHOICE,
      points: 50,
      explanation: "Restricting DB reachability prevents direct internet scanning and credential brute-forcing.",
      options: {
        create: [
          { label: "A", optionText: "To prevent direct public network exposure of the database", isCorrect: true, sortOrder: 1 },
          { label: "B", optionText: "Because Docker forbids TCP on port 5432", isCorrect: false, sortOrder: 2 }
        ]
      }
    },
    include: { options: true }
  });
  const c2q2 = await prisma.question.create({
    data: {
      courseId: course2.id,
      prompt: "Which endpoints belong on `/ready` checks?",
      questionType: QuestionType.MULTIPLE_CHOICE,
      points: 50,
      explanation: "Readiness checks verify critical dependencies like PostgreSQL and Redis.",
      options: {
        create: [
          { label: "A", optionText: "PostgreSQL connectivity", isCorrect: true, sortOrder: 1 },
          { label: "B", optionText: "Redis PING response", isCorrect: true, sortOrder: 2 },
          { label: "C", optionText: "Browser CSS theme", isCorrect: false, sortOrder: 3 }
        ]
      }
    },
    include: { options: true }
  });
  await prisma.assessmentQuestion.createMany({
    data: [
      { assessmentVersionId: c2AssessVer.id, questionId: c2q1.id, sortOrder: 1 },
      { assessmentVersionId: c2AssessVer.id, questionId: c2q2.id, sortOrder: 2 }
    ]
  });

  const c2Assign = await prisma.assignment.create({
    data: {
      courseId: course2.id,
      topicId: c2Topic2.id,
      title: "Production Reverse Proxy & Backup Runbook",
      instructions: "Document Nginx rate limits, TLS headers, and PostgreSQL backup restore verification.",
      maxScore: 100,
      passingScore: 70,
      isRequired: true
    }
  });
  await prisma.assignmentRubric.create({
    data: {
      assignmentId: c2Assign.id,
      title: "DevOps Operations Rubric",
      totalMaxPoints: 100,
      passingPoints: 70,
      criteria: {
        create: [
          { title: "Proxy & TLS Hardening", description: "HSTS, X-Frame-Options, rate limiting", maxPoints: 50, weight: 1, sortOrder: 1 },
          { title: "Backup Verification", description: "Reproducible pg_dump / pg_restore test", maxPoints: 50, weight: 1, sortOrder: 2 }
        ]
      }
    }
  });

  // Learner 1 enrolled in Course 2 (2 of 4 lessons completed -> Module 1 complete, Module 2 locked until Lesson 3)
  const enrL1C2 = await prisma.enrollment.create({
    data: {
      userId: learner1Id,
      courseId: course2.id,
      cohortCode: "COHORT-2026-Q4",
      status: EnrollmentStatus.ACTIVE
    }
  });
  await prisma.lessonProgress.createMany({
    data: [
      { enrollmentId: enrL1C2.id, lessonId: c2Lessons[0]!.id, status: ProgressStatus.COMPLETED, watchSeconds: 360, completionPct: 100, completedAt: new Date() },
      { enrollmentId: enrL1C2.id, lessonId: c2Lessons[1]!.id, status: ProgressStatus.COMPLETED, watchSeconds: 300, completionPct: 100, completedAt: new Date() }
    ]
  });
  await prisma.courseProgress.create({
    data: {
      enrollmentId: enrL1C2.id,
      completedLessons: 2,
      totalRequiredLessons: 4,
      progressPct: 50,
      lastActivityAt: new Date()
    }
  });

  // Learner 2 enrolled in Course 2 -> At-Risk & Pending Grading Submission
  const sixteenDaysAgo = new Date(Date.now() - 16 * 24 * 60 * 60 * 1000);
  const enrL2C2 = await prisma.enrollment.create({
    data: {
      userId: learner2Id,
      courseId: course2.id,
      cohortCode: "COHORT-2026-Q4",
      status: EnrollmentStatus.ACTIVE,
      enrolledAt: sixteenDaysAgo
    }
  });
  await prisma.lessonProgress.create({
    data: {
      enrollmentId: enrL2C2.id,
      lessonId: c2Lessons[0]!.id,
      status: ProgressStatus.COMPLETED,
      watchSeconds: 180,
      completionPct: 100,
      completedAt: sixteenDaysAgo
    }
  });
  const l2Attempt = await prisma.assessmentAttempt.create({
    data: {
      assessmentVersionId: c2AssessVer.id,
      enrollmentId: enrL2C2.id,
      userId: learner2Id,
      attemptNumber: 1,
      status: AttemptStatus.GRADED,
      startedAt: sixteenDaysAgo,
      submittedAt: sixteenDaysAgo
    }
  });
  const l2Result = await prisma.assessmentResult.create({
    data: {
      attemptId: l2Attempt.id,
      rawScore: 40,
      maxScore: 100,
      percentage: 40,
      passed: false,
      gradedAt: sixteenDaysAgo
    }
  });
  await prisma.grade.create({
    data: {
      enrollmentId: enrL2C2.id,
      userId: learner2Id,
      courseId: course2.id,
      sourceType: GradeSourceType.ASSESSMENT,
      assessmentResultId: l2Result.id,
      score: 40,
      maxScore: 100,
      percentage: 40,
      passed: false,
      gradedAt: sixteenDaysAgo
    }
  });
  await prisma.courseProgress.create({
    data: {
      enrollmentId: enrL2C2.id,
      completedLessons: 1,
      totalRequiredLessons: 4,
      progressPct: 25,
      assessmentScoreAvg: 40,
      lastActivityAt: sixteenDaysAgo
    }
  });
  await prisma.assignmentSubmission.create({
    data: {
      assignmentId: c2Assign.id,
      enrollmentId: enrL2C2.id,
      userId: learner2Id,
      assignedAssessorId: assessorId,
      attemptNumber: 1,
      submissionText: "Initial Nginx reverse proxy draft and pg_dump crontab script.",
      status: SubmissionStatus.SUBMITTED
    }
  });

  // 6. Course 3 (Paid Course - Payment Sandbox Demo)
  const course3 = await prisma.course.create({
    data: {
      slug: "enterprise-ai-engineering",
      title: "Enterprise AI & RAG Engineering",
      subtitle: "Evaluate retrieval quality, deterministic guardrails, and Python FastAPI pipelines",
      description:
        "Build verifiable AI backends with FastAPI, structured Pydantic contracts, evaluation harnesses, and cost/latency telemetry.",
      categoryId: catAi.id,
      createdById: authorId,
      level: CourseLevel.INTERMEDIATE,
      priceCents: 4900,
      currency: "USD",
      status: CourseStatus.PUBLISHED,
      requireSequential: true,
      passingScorePct: 75,
      estimatedHours: 6,
      publishedAt: new Date()
    }
  });
  await prisma.courseAuthor.create({ data: { courseId: course3.id, userId: authorId, canPublish: true } });
  await prisma.courseInstructor.create({ data: { courseId: course3.id, userId: instructorId, isPrimary: true } });
  const c3Topic = await prisma.topic.create({
    data: { courseId: course3.id, title: "Module 1: Evaluation Foundations", sortOrder: 1 }
  });
  await prisma.lesson.create({
    data: {
      topicId: c3Topic.id,
      title: "Deterministic Guardrails & Pydantic Schemas",
      lessonType: LessonType.TEXT,
      contentMarkdown: "# Deterministic AI Pipelines\n\nCombine strict schema validation with measurable evaluation benchmarks.",
      durationSeconds: 300,
      sortOrder: 1,
      isPreview: true
    }
  });

  await prisma.notification.create({
    data: {
      userId: learner1Id,
      type: "WELCOME",
      title: "Welcome to EduSphere LMS",
      body: "Your certificate for TypeScript & Distributed Systems Architecture is ready, and Cloud-Native Containers awaits!"
    }
  });

  console.log("EduSphere seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
