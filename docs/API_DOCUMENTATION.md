# EduSphere API Documentation (REST `/api/v1`)

## 1. Conventions & Envelope

- **Base URL**: `http://localhost:4000/api/v1` (or `https://edusphere.example.com/api/v1`)
- **OpenAPI / Swagger UI**: `GET /api/v1/docs` | Raw Spec: `GET /api/v1/openapi.json`
- **Postman Collection**: [edusphere.postman_collection.json](file:///C:/Users/chinn/Downloads/Edusphere/docs/edusphere.postman_collection.json)
- **Headers**:
  - `Authorization: Bearer <accessToken>` (or HttpOnly cookies `edusphere_access` + `X-CSRF-Token` for cookie sessions)
  - `X-Request-Id` / `X-Correlation-Id` (auto-generated UUID if omitted, echoed in every response)

### Standard Response Envelope

```json
{
  "success": true,
  "requestId": "9f12c9b4-8b5a-4f32-b78c-1a2b3c4d5e6f",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  }
}
```

### Standard Error Envelope

```json
{
  "success": false,
  "requestId": "9f12c9b4-8b5a-4f32-b78c-1a2b3c4d5e6f",
  "error": {
    "code": "LESSON_LOCKED",
    "message": "Complete prerequisite lesson before accessing this lesson.",
    "details": []
  }
}
```

---

## 2. Endpoint Reference

### Health & Observability
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Liveness probe |
| `GET` | `/api/v1/ready` | Public | Readiness check (PostgreSQL, Redis, FastAPI) |

### Authentication (`/api/v1/auth`)
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public | Register learner account (`LEARNER` role) |
| `POST` | `/auth/login` | Public | Authenticate user, issue access + rotating refresh tokens & CSRF token |
| `POST` | `/auth/refresh` | Public (refresh token) | Rotate refresh token; revokes family on replay |
| `POST` | `/auth/logout` | Auth | Revoke active refresh token & session |
| `POST` | `/auth/forgot-password` | Public | Create password reset token & queue sandbox email |
| `POST` | `/auth/reset-password` | Public | Reset password with single-use token & revoke sessions |
| `GET` | `/auth/sessions` | Auth | List active user sessions |

### Users & Roles (`/api/v1/users`, `/api/v1/roles`)
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/users/me` | Auth | Current authenticated user profile, roles & permissions |
| `PATCH` | `/users/me` | Auth | Update own display name/timezone/notification prefs |
| `GET` | `/users` | `ADMIN`, `INSTRUCTOR` | Paginated user listing with search & role filter |
| `GET` | `/users/:id` | `ADMIN` or self | Fetch user details |
| `PATCH` | `/users/:id` | `ADMIN` | Update user status or profile |
| `PUT` | `/users/:id/roles` | `ADMIN` | Assign RBAC roles |
| `GET` | `/roles` | `ADMIN` | List roles & permission mappings |

### Courses, Versioning, Topics & Lessons
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/courses` | Public / Auth | Search, filter, paginate courses (published for learners/anon; draft+owned for authors/instructors/admins) |
| `POST` | `/courses` | `COURSE_AUTHOR`, `INSTRUCTOR`, `ADMIN` | Create draft course + initial version |
| `GET` | `/courses/:id` | Public / Auth | Course details, prerequisites, topics & lessons (draft restricted to staff/owners) |
| `PATCH` | `/courses/:id` | Course Owner / `ADMIN` | Update course & log `CourseChangeHistory` |
| `DELETE` | `/courses/:id` | Course Owner / `ADMIN` | Soft-delete course (`deletedAt`) |
| `POST` | `/courses/:id/versions` | Course Author / `ADMIN` | Create new editable course version snapshot |
| `POST` | `/courses/:id/review` | `ADMIN`, `INSTRUCTOR` | Submit `ContentReviewRecord` (`APPROVED` / `CHANGES_REQUESTED`) |
| `POST` | `/courses/:id/publish` | Course Owner with `canPublish` / `ADMIN` | Publish validated course & snapshot `CourseVersion` |
| `GET` | `/courses/:id/history` | Staff / `ADMIN` | View `CourseChangeHistory` & version history |
| `GET` | `/courses/:courseId/topics` | Enrolled / Staff / Published | List ordered topics |
| `POST` | `/courses/:courseId/topics` | Course Staff / `ADMIN` | Create topic |
| `PATCH` | `/topics/:id` | Course Staff / `ADMIN` | Update topic or sort order |
| `GET` | `/topics/:topicId/lessons` | Enrolled / Staff / Published | List topic lessons |
| `POST` | `/topics/:topicId/lessons` | Course Staff / `ADMIN` | Create lesson (text/video/document) |
| `GET` | `/lessons/:id` | Enrolled / Staff | Fetch lesson + signed video playback token + signed attachment URLs (enforces sequential lock!) |
| `PATCH` | `/lessons/:id` | Course Staff / `ADMIN` | Update lesson & resources |
| `POST` | `/lessons/:id/attachments` | Course Staff / `ADMIN` | Upload private lesson attachment |

### Enrollment & Progress
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/courses/:courseId/enroll` | Auth | Validate prerequisites, payment/free status, and enroll transactionally |
| `GET` | `/enrollments/me` | Auth | Learner's enrollments & progress summary |
| `GET` | `/courses/:courseId/enrollments` | Course Staff / `ADMIN` | Instructor/Admin roster view |
| `GET` | `/courses/:courseId/progress` | Enrolled / Course Staff / `ADMIN` | Detailed topic & lesson progress |
| `POST` | `/lessons/:lessonId/progress` | Enrolled Learner | Persist watch time/completion & unlock subsequent eligible lessons |
| `GET` | `/progress/me` | Auth | Aggregate learner progress across courses |

### Assessments & Attempts
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/courses/:courseId/assessments` | Course Staff / `ADMIN` | Create assessment, policy & initial version |
| `POST` | `/assessments/:id/questions` | Course Staff / `ADMIN` | Add MCQ/true-false questions & options |
| `POST` | `/assessments/:id/versions` | Course Staff / `ADMIN` | Freeze new `AssessmentVersion` snapshot |
| `GET` | `/assessments/:id` | Enrolled / Staff | Learner view strips `isCorrect` answer keys; staff sees full editor metadata |
| `POST` | `/assessments/:id/attempts` | Enrolled Learner | Transactional attempt creation (enforces enrollment, sequential prereq, deadline, maxAttempts) |
| `GET` | `/attempts/:id` | Attempt Owner / Staff | Fetch attempt questions (answer keys hidden until policy allows) |
| `POST` | `/attempts/:id/submit` | Attempt Owner | Atomic submission -> FastAPI MCQ grading -> `AssessmentResult` + `Grade` |
| `POST` | `/attempts/:id/re-evaluate` | `INSTRUCTOR`, `ASSESSOR`, `ADMIN` | Re-evaluate attempt with audit log |

### Assignments, Submissions & Grading
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/courses/:courseId/assignments` | Course Staff / `ADMIN` | Create assignment & rubric criteria |
| `GET` | `/assignments/:id` | Enrolled / Staff | View assignment requirements & rubric |
| `POST` | `/assignments/:id/submissions` | Enrolled Learner | Upload submission file/text (validates MIME/size/deadline/duplicate) |
| `GET` | `/submissions` | `ASSESSOR`, `INSTRUCTOR`, `ADMIN` | Assigned grading queue |
| `GET` | `/submissions/:id` | Owner / Assigned Assessor / Course Instructor / `ADMIN` | Submission + signed file download URL + rubric |
| `POST` | `/submissions/:id/grade` | `ASSESSOR`, `INSTRUCTOR`, `ADMIN` | Score rubric criteria -> FastAPI aggregation -> persist `Grade` + `Feedback` |
| `GET` | `/submissions/:id/feedback` | Owner / Staff | View rubric breakdown & feedback |
| `GET` | `/grades/me` | Auth | Learner grade ledger |

### Certificates
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/certificates/me` | Auth | Learner's issued certificates |
| `POST` | `/courses/:courseId/certificates/issue` | Enrolled Learner / `ADMIN` | Server-side eligibility evaluation & atomic certificate generation |
| `GET` | `/certificates/:id` | Owner / Staff / `ADMIN` | Certificate details & template payload |
| `GET` | `/certificates/verify/:verificationCode` | Public | Public verification endpoint logging `CertificateVerification` |

### Analytics, Notifications, Integrations & Governance
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/analytics/courses/:courseId` | Course Instructor / `ADMIN` | Proxies PostgreSQL aggregates -> FastAPI course completion analytics |
| `GET` | `/analytics/learners/:learnerId` | Self / Course Instructor / `ADMIN` | Learner velocity & progress analytics |
| `GET` | `/analytics/cohorts/:cohortId` | `INSTRUCTOR`, `ADMIN` | Cohort score quartiles & completion metrics |
| `GET` | `/analytics/at-risk` | `INSTRUCTOR`, `ADMIN` | Deterministic at-risk learner report |
| `GET` | `/notifications/me` | Auth | List user notifications & unread count |
| `PATCH` | `/notifications/:id/read` | Owner | Mark notification read |
| `PATCH` | `/notifications/read-all` | Auth | Mark all user notifications read |
| `GET` | `/integrations/status` | `ADMIN`, `INSTRUCTOR` | List configured integration modes & metadata |
| `GET` | `/integrations/sandbox-mail` | `ADMIN` | List recent captured sandbox email/ICS files |
| `POST` | `/integrations/payments/checkout` | Auth | Create paid-course sandbox checkout session |
| `POST` | `/integrations/payments/webhook` | HMAC Signature | Process signed payment webhook idempotently |
| `GET` | `/integrations/files/:storageKey` | Signed HMAC URL | Serve private uploaded/lesson files after verifying expiring HMAC signature |
| `GET` | `/integrations/video/stream/:lessonId` | Playback JWT/HMAC | Token-verified streaming endpoint |
| `POST` | `/imports/courses/:courseId/csv` | `COURSE_AUTHOR`, `ADMIN` | Validate via FastAPI & queue `csv-import` BullMQ job |
| `GET` | `/admin/audit-logs` | `ADMIN` | Searchable immutable audit trail |
| `GET` | `/admin/jobs` | `ADMIN` | Inspect BullMQ / `BackgroundJobRecord` & retry failed jobs |
