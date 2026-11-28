# EduSphere Automated Testing Strategy & Coverage (Assessment 12)

## Test Suites

1. **Python FastAPI Service (`services/analytics/tests/`)**
   - Runner: `python -m pytest services/analytics/tests -v --cov=services/analytics/app`
   - Result: `11 passed` (`94%` coverage across 691 statements)
   - Covers: internal auth enforcement (`401`), deterministic MCQ grading (exact + partial credit + 500-question performance benchmark), weighted rubric aggregation + overflow validation (`422`), Pandas CSV validation (`QUESTIONS`, `ENROLLMENTS`, `LESSONS`, invalid/empty rows), assignment metadata & executable blocking, certificate eligibility prep, course funnel analytics, learner progress velocity, cohort quartiles, and deterministic at-risk scoring.
2. **Express Backend (`apps/backend/tests/`)**
   - Runner: `npm --workspace=apps/backend run test:coverage` (isolated `edusphere_test` PostgreSQL DB enforced by `tests/setup.ts`)
   - Result: `16 passed` across 5 test files (`80.26%` statement/line coverage)
   - Covers: registration, login, refresh token rotation & reuse family revocation, CSRF double-submit enforcement, password reset session invalidation, RBAC across all 5 roles, anti-IDOR ownership checks, full E2E workflow, concurrent enrollment & concurrent attempt locking, sequential lesson unlock bypass rejection, answer-key stripping, attempt limits, duplicate submissions, file upload MIME rejection, rubric grading overflow, paid checkout + HMAC webhook replay protection, FastAPI timeout resilience, BullMQ CSV import persistence (`QUESTIONS`/`LESSONS`/`ENROLLMENTS`), and all 5 Assessment 15 incident regressions.
3. **Next.js Frontend (`apps/frontend/tests/`)**
   - Runner: `npm --workspace=apps/frontend run test`
   - Result: `6 passed`
   - Covers: React Hook Form + Zod form validation, quick-fill role login UX, role-restricted `PortalShell` rendering guards, learner notifications read/mark-all-read flow, catalog search/level filtering, settings & notification preferences persistence, and assessor weighted rubric scoring submission.
4. **End-to-End Browser Verification (`tests/e2e.spec.ts`)**
   - Runner: `npx playwright test --reporter=list`
   - Result: `8 passed`
   - Covers: Live Next.js + Express + PostgreSQL + Redis + FastAPI browser flows across public catalog, certificate verification, learner login/dashboard/certificates, instructor analytics & at-risk learners, course author studio, assessor live rubric grading, admin oversight console, new learner registration + enrollment + lesson completion, and live author quiz creation + publishing -> learner quiz attempt & auto-grading.
