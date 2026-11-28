# EduSphere Incident Simulation & Root Cause Analysis Reports (Assessment 15)

All five operational incidents were reproduced, diagnosed across application logs and PostgreSQL records, fixed in source code, and locked down with automated regression tests in [incidents-regression.test.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/tests/incidents-regression.test.ts).

---

## INC-001: Incorrect Rubric Grades Due to Weight Omission

- **Incident ID**: `INC-001`
- **Description**: Weighted assignment rubrics produced inaccurate percentages when client-side or unweighted summation ignored `rubric_criteria.weight`.
- **Severity**: High (P1)
- **Impact**: Learners scoring high on heavily weighted core criteria but low on minor formatting criteria received failing grades (e.g., 60% instead of 80%).
- **Reproduction**: Submitted a 2-criterion rubric (`Core Design` max 50, weight `3.0`, score `50`; `Formatting` max 50, weight `1.0`, score `10`). Unweighted calculation yields `60/100 = 60%` (Fail), whereas weighted calculation `(50*3 + 10*1) / (50*3 + 50*1) = 160/200 = 80%` (Pass).
- **Log & DB Evidence**: `POST /api/v1/submissions/:id/grade` logs show payload routed to Python FastAPI `/internal/v1/grading/rubric`, inspecting `rubric_criteria.weight` and `grades.percentage`.
- **Root Cause**: Aggregating raw points without multiplying by criterion weight or delegating to the authoritative Python rubric aggregator.
- **Resolution**: Enforced authoritative server-side rubric aggregation via `analyticsClient.aggregateRubric()` in [grading.routes.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/src/modules/grading/grading.routes.ts) and [grading.py](file:///C:/Users/chinn/Downloads/Edusphere/services/analytics/app/processors/grading.py), validating `0 <= pointsAwarded <= maxPoints`.
- **Preventive Actions**: Strict Zod schema checks, server-only grade computation, and audit logging on every grade write.
- **Test Evidence**: `INC-001: prevents unweighted rubric miscalculation and rejects direct score manipulation` in `apps/backend/tests/incidents-regression.test.ts` (asserts `percentage === 80` and `passed === true`).

---

## INC-002: Duplicated Assessment Attempts Under Concurrent Requests

- **Incident ID**: `INC-002`
- **Description**: Two simultaneous `POST /api/v1/assessments/:id/attempts` requests from the same learner bypassed `maxAttempts = 1`, producing two active `AssessmentAttempt` rows.
- **Severity**: High (P1)
- **Impact**: Learners could bypass attempt caps or create duplicate attempt records.
- **Reproduction**: Fired concurrent `Promise.all([POST /attempts, POST /attempts])` on an assessment with `maxAttempts = 1`.
- **Log & DB Evidence**: `assessment_attempts` table inspection & `http_request` structured logs showing concurrent requests on the same `enrollmentId`.
- **Root Cause**: Non-serialized read-then-insert race condition when checking `existingAttempts.length < maxAttempts`.
- **Resolution**: Wrapped attempt creation in a `Serializable` Prisma transaction acquiring a PostgreSQL row-level lock (`SELECT id FROM enrollments WHERE id = $1 FOR UPDATE`) combined with unique index `(assessmentVersionId, userId, attemptNumber)` in [attempts.service.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/src/modules/attempts/attempts.service.ts).
- **Preventive Actions**: Row-level locking on parent enrollment plus atomic conditional `updateMany` (`IN_PROGRESS -> SUBMITTED`) on submission.
- **Test Evidence**: `INC-002: prevents duplicated assessment attempts under concurrent start calls` verifies `assessmentAttempt.count === 1` in PostgreSQL.

---

## INC-003: Progress & Eligibility Desynchronization After Re-Evaluation

- **Incident ID**: `INC-003`
- **Description**: After correcting an assessment question's errata and re-evaluating an attempt from Fail to Pass, `course_progress.assessment_score_avg` and `is_eligible_for_certificate` remained stale.
- **Severity**: Medium-High (P2)
- **Impact**: Learners who passed upon re-evaluation remained blocked from issuing certificates and displayed outdated averages.
- **Reproduction**: Learner failed quiz (`0%`), author corrected option `isCorrect` key, instructor invoked `POST /api/v1/attempts/:id/re-evaluate`.
- **Log & DB Evidence**: `assessment_results.passed` flipped to `true` while `course_progress.is_eligible_for_certificate` stayed `false` unless recomputed inside the same transaction.
- **Root Cause**: Re-evaluation updated `assessment_results` without triggering `recomputeCourseProgress` and updating the linked `grades` row atomically.
- **Resolution**: Updated `reEvaluateAttempt` in [attempts.service.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/src/modules/attempts/attempts.service.ts) to atomically update `AssessmentResult`, `Grade` (`status = RE_EVALUATED`), and invoke `recomputeCourseProgress(attempt.enrollmentId, tx)` inside the transaction.
- **Preventive Actions**: Centralized all progress/eligibility recalculations into `recomputeCourseProgress` called in every lesson, quiz, submission, and re-evaluation transaction.
- **Test Evidence**: `INC-003: keeps CourseProgress synchronized when assessment is re-evaluated` verifies `assessmentScoreAvg === 100` and `isEligibleForCertificate === true`.

---

## INC-004: Broken or Unauthorized Video Stream Access

- **Incident ID**: `INC-004`
- **Description**: Video playback failed with expired tokens or risked unauthorized access when playback URLs were shared across unenrolled accounts.
- **Severity**: High (P1)
- **Impact**: Enrolled learners saw broken players on expired tokens; unenrolled accounts could potentially stream gated lesson media if enrollment wasn't verified alongside the signature.
- **Reproduction**: Requested `/api/v1/integrations/video/stream/:lessonId` with an expired HMAC token (`-60s`) and with an unenrolled user's token.
- **Log & DB Evidence**: `GET /api/v1/integrations/video/stream/:lessonId` structured logs returned `401 INVALID_VIDEO_TOKEN` and `403 VIDEO_ACCESS_DENIED`.
- **Root Cause**: Relying solely on static URLs or unverified tokens without checking both token expiry/HMAC signature AND live enrollment status.
- **Resolution**: Implemented HMAC-SHA256 expiring playback tokens (`createSignedVideoToken` / `verifySignedVideoToken`) in [storage.service.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/src/modules/integrations/storage.service.ts) and double-checked `Enrollment` / staff status in [integrations.routes.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/src/modules/integrations/integrations.routes.ts).
- **Preventive Actions**: Short-lived 30-minute playback tokens minted dynamically on `GET /lessons/:id` after sequential unlock passes.
- **Test Evidence**: `INC-004: rejects expired/forged video playback tokens and allows valid enrolled stream tokens` verifies 401/403 rejections and 200 stream manifest when enrolled.

---

## INC-005: Incorrect Certificate Issuance on Incomplete Academic Criteria

- **Incident ID**: `INC-005`
- **Description**: Learners who finished 100% of reading/video lessons could trigger certificate issuance even if a required assessment was failed (`< passingScorePct`).
- **Severity**: Critical (P0)
- **Impact**: Unqualified learners would receive valid verifiable certificates.
- **Reproduction**: Enrolled learner completed 100% of lessons (`LessonProgress`), failed the required quiz (`0% < 80%`), and called `POST /api/v1/courses/:courseId/certificates/issue`.
- **Log & DB Evidence**: `Certificate` issuance endpoint logs and `assessment_results` check.
- **Root Cause**: Checking lesson completion percentage (`progressPct === 100`) without cross-checking all required assessments and required assignments against passing thresholds.
- **Resolution**: Server-side eligibility gate in [certificates.routes.ts](file:///C:/Users/chinn/Downloads/Edusphere/apps/backend/src/modules/certificates/certificates.routes.ts) + `prepareCertificate` in [metadata.py](file:///C:/Users/chinn/Downloads/Edusphere/services/analytics/app/processors/metadata.py) verifies all required lessons, passing assessments, and passing assignments before issuing a `Certificate`.
- **Preventive Actions**: Unique `(userId, courseId)` DB constraint, server-only issuance, and comprehensive regression tests.
- **Test Evidence**: `INC-005: blocks certificate issuance when required assessment was failed despite 100% lesson progress` verifies `409 CERTIFICATE_NOT_ELIGIBLE`.
