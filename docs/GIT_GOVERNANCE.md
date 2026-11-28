# EduSphere Git & Course-Content Governance (Assessment 10)

## 1. Repository Branching & Protection Policy

- **`main`**: Production-ready branch. Requires passing CI (`python-analytics`, `frontend-checks`, `backend-checks`, `security-and-docker`), minimum 1 code-owner review, linear or squash-merged history, and zero direct pushes.
- **`develop` / feature branches**: Feature work occurs on scoped branches (`feat/<scope>`, `fix/<scope>`, `chore/<scope>`).
- **Database Migration Review**: Any PR modifying `apps/backend/prisma/schema.prisma` or adding `apps/backend/prisma/migrations/*` requires peer sign-off verifying backward-compatibility, index coverage, restrictive foreign keys on academic records, and rollback safety.

---

## 2. Course Content & Assessment Versioning Governance

EduSphere enforces immutable academic version governance inside PostgreSQL:

1. **Course Versioning (`course_versions`)**:
   - Creating a course initializes `CourseVersion v1 (DRAFT)` and records `COURSE_CREATED` in `course_change_history`.
   - Authors capture snapshots via `POST /api/v1/courses/:id/versions`.
   - Editorial reviewers submit structured sign-offs (`APPROVED` or `CHANGES_REQUESTED`) via `POST /api/v1/courses/:id/review` stored in `content_review_records`.
   - Publishing (`POST /api/v1/courses/:id/publish`) validates completeness, supersedes prior `PUBLISHED` versions, publishes the new snapshot, updates `courses.published_version_id`, and logs `COURSE_PUBLISHED`.
2. **Assessment Versioning (`assessment_versions`)**:
   - Learners always attempt a frozen `AssessmentVersion`.
   - Creating a new version (`POST /api/v1/assessments/:id/versions`) preserves historical `assessment_attempts` and `assessment_results` tied to earlier versions without retroactively mutating completed learner exams.
