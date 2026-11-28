# EduSphere Database Design

## 1. Overview & Standards

- **Engine**: PostgreSQL 18 (Primary System of Record)
- **ORM & Migrations**: Prisma ORM (`apps/backend/prisma/schema.prisma`)
- **Primary Keys**: UUID v4 (`@id @default(uuid()) @db.Uuid`) across all entities.
- **Timestamps**: `createdAt` (`@default(now())`) and `updatedAt` (`@updatedAt`) on mutable entities.
- **Integrity Rules**:
  - Unique constraints prevent duplicate enrollments (`(userId, courseId)`), duplicate role assignments (`(userId, roleId)`), duplicate attempt sequence numbers (`(assessmentVersionId, userId, attemptNumber)`), duplicate certificates (`(userId, courseId)`), and duplicate rubric scores (`(submissionId, criterionId)`).
  - Restrictive foreign keys (`onDelete: Restrict`) protect historical academic records (`AssessmentVersion`, `AssessmentAttempt`, `Grade`, `Certificate`) from accidental orphan cascades.
  - Soft deletes (`deletedAt`) applied only where justified (`Course`, `User` deactivation via `status`) while keeping academic & audit trails intact.

---

## 2. Entity Groups (46 Normalized Models)

### 2.1 Authentication, RBAC & Sessions
1. `users`: Core identity (`email`, `passwordHash`, `fullName`, `status`, `avatarUrl`, `timezone`).
2. `roles`: Canonical roles (`LEARNER`, `INSTRUCTOR`, `COURSE_AUTHOR`, `ASSESSOR`, `ADMIN`).
3. `permissions`: Granular permissions (`course:create`, `course:publish`, `grade:write`, `certificate:issue`, `user:manage`, etc.).
4. `user_roles`: M:N link (`userId`, `roleId`, `assignedBy`).
5. `role_permissions`: M:N link (`roleId`, `permissionId`).
6. `user_sessions`: Active login sessions (`userAgent`, `ipAddress`, `expiresAt`, `revokedAt`).
7. `refresh_tokens`: Rotating refresh token store (`tokenHash`, `familyId`, `sessionId`, `replacedById`, `expiresAt`, `revokedAt`).
8. `password_reset_tokens`: Single-use hashed reset tokens with expiry.

### 2.2 Course Management & Authoring Governance
9. `course_categories`: Hierarchical or flat catalog categories (`slug`, `name`, `description`).
10. `courses`: Master course record (`slug`, `title`, `subtitle`, `description`, `level`, `priceCents`, `currency`, `status`, `requireSequential`, `passingScorePct`, `publishedVersionId`, `deletedAt`).
11. `course_versions`: Immutable/versioned snapshots of course structure (`versionNumber`, `status`, `changelog`, `snapshotJson`, `publishedAt`, `createdById`).
12. `course_authors`: Explicit authoring permissions per course (`courseId`, `userId`, `canPublish`).
13. `course_instructors`: Instructor assignments per course (`courseId`, `userId`, `isPrimary`).
14. `course_prerequisites`: Directed prerequisite edges (`courseId`, `prerequisiteCourseId`, `minScorePct`).
15. `topics`: Ordered course modules/sections (`courseId`, `title`, `description`, `sortOrder`, `isPublished`).
16. `lessons`: Individual learning units (`topicId`, `title`, `lessonType` (`VIDEO`|`DOCUMENT`|`TEXT`|`MIXED`), `contentMarkdown`, `videoAssetKey`, `durationSeconds`, `sortOrder`, `isRequired`, `isPreview`, `isPublished`).
17. `lesson_resources`: External/structured reference links (`lessonId`, `title`, `resourceType`, `url`, `metadataJson`).
18. `lesson_attachments`: Private downloadable files stored via signed object storage (`lessonId`, `fileName`, `mimeType`, `sizeBytes`, `storageKey`, `checksumSha256`).

### 2.3 Enrollment & Learning Progress
19. `enrollments`: Authoritative learner enrollment (`userId`, `courseId`, `cohortCode`, `status` (`PENDING_PAYMENT`|`ACTIVE`|`COMPLETED`|`DROPPED`|`SUSPENDED`), `enrolledAt`, `completedAt`, `paymentRef`).
20. `lesson_progress`: Granular per-lesson state (`enrollmentId`, `lessonId`, `status` (`NOT_STARTED`|`IN_PROGRESS`|`COMPLETED`), `watchSeconds`, `completionPct`, `lastPositionSeconds`, `completedAt`).
21. `course_progress`: Materialized summary per enrollment (`enrollmentId`, `completedLessons`, `totalRequiredLessons`, `progressPct`, `assessmentScoreAvg`, `assignmentScoreAvg`, `isEligibleForCertificate`, `lastActivityAt`).
22. `learning_activity_logs`: Append-only engagement telemetry (`userId`, `courseId`, `lessonId`, `eventType`, `durationSeconds`, `metadataJson`).

### 2.4 Assessments & Attempts
23. `assessments`: Course assessment header (`courseId`, `topicId`, `title`, `description`, `assessmentType`, `isRequired`, `activeVersionId`).
24. `assessment_versions`: Immutable snapshot of assessment & questions (`assessmentId`, `versionNumber`, `title`, `instructions`, `isPublished`, `createdById`).
25. `questions`: Question bank items (`courseId`, `prompt`, `questionType` (`SINGLE_CHOICE`|`MULTIPLE_CHOICE`|`TRUE_FALSE`), `points`, `explanation`, `difficulty`, `tags`).
26. `question_options`: Choices per question (`questionId`, `label`, `optionText`, `isCorrect`, `sortOrder`).
27. `assessment_questions`: Versioned binding (`assessmentVersionId`, `questionId`, `sortOrder`, `pointsOverride`).
28. `assessment_policies`: Rules per assessment (`assessmentId`, `maxAttempts`, `timeLimitMinutes`, `passingScorePct`, `dueAt`, `allowLateSubmission`, `shuffleQuestions`, `showCorrectAfterSubmit`, `requireSequentialLessons`).
29. `assessment_attempts`: Transactional learner attempts (`assessmentVersionId`, `enrollmentId`, `userId`, `attemptNumber`, `status` (`IN_PROGRESS`|`SUBMITTED`|`GRADED`|`EXPIRED`), `startedAt`, `submittedAt`, `expiresAt`, `clientSubmissionId`).
30. `attempt_answers`: Learner selections per attempt (`attemptId`, `questionId`, `selectedOptionIds`, `isCorrect`, `pointsEarned`).
31. `assessment_results`: Authoritative computed result (`attemptId`, `rawScore`, `maxScore`, `percentage`, `passed`, `gradedByService`, `gradedAt`, `gradingMetaJson`).

### 2.5 Assignments, Rubrics & Grading
32. `assignments`: Course assignment definition (`courseId`, `topicId`, `title`, `instructions`, `dueAt`, `maxScore`, `allowedMimeTypes`, `maxFileSizeBytes`, `allowResubmission`, `isRequired`).
33. `assignment_rubrics`: Rubric bound to an assignment (`assignmentId`, `title`, `totalMaxPoints`, `passingPoints`).
34. `rubric_criteria`: Individual scored dimensions (`rubricId`, `title`, `description`, `maxPoints`, `weight`, `sortOrder`).
35. `assignment_submissions`: Learner submissions (`assignmentId`, `enrollmentId`, `userId`, `assignedAssessorId`, `attemptNumber`, `submissionText`, `status` (`SUBMITTED`|`UNDER_REVIEW`|`GRADED`|`RETURNED`), `isLate`, `submittedAt`).
36. `submission_files`: Uploaded artifact metadata (`submissionId`, `fileName`, `mimeType`, `sizeBytes`, `storageKey`, `checksumSha256`, `metadataValidationJson`).
37. `rubric_scores`: Per-criterion score (`submissionId`, `criterionId`, `pointsAwarded`, `comment`, `scoredById`).
38. `grades`: Unified official grade ledger (`enrollmentId`, `userId`, `courseId`, `sourceType` (`ASSESSMENT`|`ASSIGNMENT`), `assessmentResultId`, `submissionId`, `score`, `maxScore`, `percentage`, `passed`, `gradedById`, `status` (`FINAL`|`RE_EVALUATED`), `gradedAt`).
39. `feedback`: Structured qualitative feedback (`submissionId`, `authorId`, `summary`, `strengths`, `improvements`, `isPublished`).

### 2.6 Certificates
40. `certificate_templates`: Branded certificate layout & text templates (`name`, `code`, `layoutJson`, `isDefault`).
41. `certificates`: Issued learner certificates (`userId`, `courseId`, `enrollmentId`, `templateId`, `verificationCode`, `finalScorePct`, `honorsTier`, `issuedAt`, `revokedAt`, `revocationReason`, `payloadJson`).
42. `certificate_verifications`: Verification audit log (`certificateId`, `verificationCode`, `verifiedAt`, `verifierIp`, `userAgent`, `status`).

### 2.7 Notifications, Integrations, Outbox & Audit Governance
43. `notifications`: User inbox notifications (`userId`, `type`, `title`, `body`, `payloadJson`, `readAt`).
44. `notification_preferences`: Per-user channel preferences (`userId`, `emailEnabled`, `inAppEnabled`, `calendarEnabled`).
45. `integration_configs`: Encrypted/masked non-secret provider metadata (`provider`, `mode` (`SANDBOX`|`MOCK`|`LIVE`), `isEnabled`, `configJson`).
46. `webhook_events`: Inbound/outbound webhook log with idempotency key (`provider`, `externalEventId`, `eventType`, `signatureValid`, `status`, `payloadJson`, `processedAt`).
47. `background_job_records`: BullMQ job lifecycle ledger (`queueName`, `jobId`, `jobName`, `status`, `attemptsMade`, `payloadJson`, `resultJson`, `failedReason`).
48. `outbox_events`: Transactional outbox for reliable event publishing (`aggregateType`, `aggregateId`, `eventType`, `payloadJson`, `status` (`PENDING`|`PUBLISHED`|`FAILED`), `publishedAt`).
49. `audit_logs`: Immutable security & domain audit trail (`actorId`, `action`, `resourceType`, `resourceId`, `requestId`, `ipAddress`, `beforeJson`, `afterJson`).
50. `course_change_history`: Authoring diff & lifecycle log (`courseId`, `versionNumber`, `actorId`, `changeType`, `summary`, `diffJson`).
51. `content_review_records`: Editorial approval records (`courseId`, `courseVersionId`, `reviewerId`, `decision` (`APPROVED`|`CHANGES_REQUESTED`), `notes`).

---

## 3. Indexing & Concurrency Strategy

- **Hot Path Indexes**:
  - `enrollments (user_id, status)`, `enrollments (course_id, status)`
  - `lesson_progress (enrollment_id, status)`
  - `assessment_attempts (user_id, assessment_version_id, status)`
  - `assignment_submissions (assigned_assessor_id, status)`, `assignment_submissions (assignment_id, user_id)`
  - `audit_logs (resource_type, resource_id, created_at)`
  - `outbox_events (status, created_at)`
- **Critical Transactions**:
  - Enrollment creation + `CourseProgress` initialization
  - Assessment attempt start (checking attempt limits under row lock)
  - Assessment submission + FastAPI grading persistence + `Grade` + `CourseProgress` update
  - Rubric grading + `Grade` + `Feedback` + `OutboxEvent`
  - Certificate eligibility verification + issuance + `OutboxEvent`

---

## 4. Migration & Rollback Policy

- Migrations are managed strictly via `npx prisma migrate dev` (development) and `npx prisma migrate deploy` (CI/staging/production).
- Every migration requires schema diff review and backward-compatible expansion before destructive column changes.
- Rollback procedure:
  1. Take automated pre-deploy `pg_dump` snapshot (`infrastructure/scripts/backup-db.ps1` / `.sh`).
  2. If rollback is needed, restore database snapshot or apply explicit compensating SQL migration (`prisma migrate resolve --rolled-back`).
