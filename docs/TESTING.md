# EduSphere Automated Testing Strategy & Coverage (Assessment 12)

## Test Suites

1. **Python FastAPI Service (`services/analytics/tests/`)**
   - Runner: `python -m pytest services/analytics/tests -v`
   - Covers: internal auth enforcement (`401`), deterministic MCQ grading (exact + partial credit + 500-question performance benchmark), weighted rubric aggregation + overflow validation (`422`), Pandas CSV validation, assignment metadata & executable blocking, certificate eligibility prep, course funnel analytics, learner progress velocity, cohort quartiles, and deterministic at-risk scoring.
2. **Express Backend (`apps/backend/tests/`)**
   - Runner: `npm --workspace=apps/backend run test` (isolated `edusphere_test` PostgreSQL DB enforced by `tests/setup.ts`)
   - Covers: registration, login, refresh token rotation & reuse family revocation, CSRF double-submit enforcement, password reset session invalidation, RBAC across all 5 roles, anti-IDOR ownership checks, full E2E workflow, concurrent enrollment & concurrent attempt locking, sequential lesson unlock bypass rejection, answer-key stripping, attempt limits, duplicate submissions, file upload MIME rejection, rubric grading overflow, paid checkout + HMAC webhook replay protection, FastAPI timeout resilience, and all 5 Assessment 15 incident regressions.
3. **Next.js Frontend (`apps/frontend/tests/`)**
   - Runner: `npm --workspace=apps/frontend run test`
   - Covers: React Hook Form + Zod form validation, quick-fill role login UX, and role-restricted `PortalShell` rendering guards.
4. **End-to-End Browser Verification (`tests/e2e.spec.ts`)**
   - Runner: `npx playwright test`
   - Covers: Live Next.js + Express + PostgreSQL + FastAPI browser flows across public catalog, certificate verification, learner login/dashboard, course player, and staff portal navigation.
