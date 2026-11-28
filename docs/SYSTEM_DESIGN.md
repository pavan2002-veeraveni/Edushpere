# EduSphere System Design Document

## 1. Architectural Principles

EduSphere is structured as a three-component modular platform with strict separation of responsibilities:

1. **Frontend (`apps/frontend` – Next.js App Router + TypeScript)**
   - Responsible strictly for presentation, routing, form UX, optimistic/cached server state via TanStack Query, and role-aware navigation.
   - Communicates exclusively with the Express REST API (`/api/v1`) and never houses authoritative grading, prerequisite, or certificate eligibility rules.
2. **Core Backend (`apps/backend` – Express.js + TypeScript + Prisma + BullMQ)**
   - Single authoritative system of record for all LMS business transactions, authentication, RBAC, resource-level authorization, workflow state transitions, and audit logs.
   - Owns PostgreSQL persistence via Prisma ORM and orchestrates async background jobs via Redis + BullMQ using a transactional outbox pattern.
3. **Analytics & Grading Micro-Service (`services/analytics` – Python 3 + FastAPI + Pandas + NumPy)**
   - Stateless computational service without direct write ownership of authoritative LMS tables.
   - Receives structured JSON/CSV payloads from Express over authenticated internal HTTP (`X-Internal-Service-Token`, strict request timeout, correlation ID propagation) for deterministic MCQ grading, rubric aggregation, CSV validation, assignment metadata checks, certificate payload enrichment, and cohort/learner/at-risk analytics.

---

## 2. Core Subsystem Architecture

### 2.1 Authentication & Session Architecture
- **Dual-compatible token transport**: Access JWT (`15m`, HS256/configurable secret) and Refresh JWT (`7d`) are issued on login/registration. Clients can authenticate via `Authorization: Bearer <token>` or HttpOnly `SameSite=Lax` cookies (`edusphere_access`, `edusphere_refresh`) paired with CSRF double-submit header validation (`X-CSRF-Token`) on mutating cookie requests.
- **Refresh Token Rotation & Replay Detection**: Each refresh token belongs to a `familyId` and is persisted as a SHA-256 hash in `refresh_tokens`. Using a refresh token rotates it atomically in a database transaction. Replaying an already-rotated or revoked token triggers immediate family revocation (`revokedAt`) and session invalidation, mitigating token theft.
- **Role-Based & Resource-Level Authorization**:
  - Roles: `LEARNER`, `INSTRUCTOR`, `COURSE_AUTHOR`, `ASSESSOR`, `ADMIN`.
  - Middleware enforces authentication (`requireAuth`), permission/role checks (`requireRoles` / `requirePermission`), and service-level resource ownership checks (e.g., instructor/author assignment, assessor assignment, learner enrollment ownership).

### 2.2 Progress & Assessment Engine (Server-Enforced)
- **Course Versioning**: Courses maintain an active draft and published `CourseVersion` snapshots plus `CourseChangeHistory` and `ContentReviewRecord`.
- **Enrollment & Prerequisites**: Enrollment validates course status (`PUBLISHED`), `CoursePrerequisite` completion, and payment status (for paid courses via payment sandbox), enforced inside a Prisma transaction with unique `(userId, courseId)` constraint to eliminate duplicate concurrent enrollments.
- **Sequential Lesson Unlocking**: When `course.requireSequential` or lesson prerequisite is set, `POST /lessons/:lessonId/progress` and `GET /lessons/:id` verify prior required lessons in topic/lesson order are `COMPLETED` before granting access or video playback tokens.
- **Assessment Policies & Concurrency**:
  - `AssessmentVersion` snapshots freeze questions/options per version so active/historical attempts remain consistent if an author edits a draft assessment later.
  - `AssessmentPolicy` governs `maxAttempts`, `timeLimitMinutes`, `passingScorePct`, `dueAt`, `allowLateSubmission`, and `showResultsPolicy`.
  - `POST /assessments/:id/attempts` executes in a `Serializable`/row-locked transaction checking enrollment, prerequisites, deadline, and attempt count, guaranteeing concurrent requests cannot exceed `maxAttempts`.
  - Answer keys (`isCorrect`) are stripped from all learner-facing endpoints until allowed after grading.
  - `POST /attempts/:id/submit` uses conditional atomic update (`status = IN_PROGRESS -> SUBMITTED`) to prevent duplicate submissions under race conditions, invokes FastAPI deterministic grading (with verified internal fallback on transient failure), persists `AssessmentResult` + `Grade`, and updates `CourseProgress`.

### 2.3 Assignment, Rubric Grading & Certificate Issuance
- **Assignments & Submissions**: Learners upload files or artifact payloads; backend validates MIME type, size limit, deadline, and enrollment, stores files in private signed object storage (`storage/objects`), and enqueues `assignment-processing`.
- **Rubric Grading**: Assessors score each `RubricCriterion` (`rubric_scores`). Backend calls FastAPI rubric aggregation, persists `Grade` and `Feedback` atomically, records audit logs, and dispatches learner notification jobs.
- **Certificate Eligibility**: `POST /courses/:courseId/certificates/issue` (and automatic eligibility evaluation after course completion) checks server-side that 100% of required lessons are completed, all required assessments have passing results, and all required assignments have passing grades. Generates a unique cryptographic `verificationCode` (`EDU-YYYY-XXXXXXXX`) and stores a verifiable record accessible at `GET /certificates/verify/:verificationCode`.

### 2.4 Asynchronous Processing & Transactional Outbox
- Critical domain mutations write an `OutboxEvent` inside the same PostgreSQL transaction as business data.
- A background outbox relay publishes pending events to BullMQ queues (`email-notifications`, `certificate-generation`, `analytics-processing`, `csv-import`, `assignment-processing`, `integration-webhooks`) with deterministic `jobId` keys for idempotency, exponential backoff retries, `BackgroundJobRecord` tracking, and Dead-Letter Queue (DLQ) inspection/retry endpoints for Admins.

### 2.5 EdTech Integrations (Sandbox vs Mock Distinction)
- **Local Signed Object Storage** *(Local Sandbox)*: Disk-backed private object store with HMAC-SHA256 expiring download URLs (`storage/objects`), abstracting S3-compatible operations.
- **Video Streaming Provider** *(Sandbox)*: Token-gated HTTP range-capable MP4/WebM/manifest streaming endpoint validating short-lived HMAC playback tokens tied to `(userId, lessonId, enrollmentId)`.
- **Email & Calendar Sandbox** *(Sandbox)*: Generates structured `.eml`/JSON messages and RFC 5545 `.ics` calendar invites written to `storage/sandbox-mail` and logged in `notifications` / `webhook_events`.
- **Payment Checkout Sandbox** *(Sandbox)*: Simulated checkout session creation and HMAC-SHA256 signed webhook delivery (`POST /api/v1/integrations/payments/webhook`) with idempotency keys and replay protection. Never connects to real payment networks.

---

## 3. Observability, Resilience & Failure Handling

- **Structured JSON Logging**: Every HTTP request and BullMQ job carries `requestId` / `correlationId`, `userId`, `route`, `statusCode`, and `durationMs`.
- **Health & Readiness**:
  - `GET /api/v1/health`: Liveness check (process uptime, version).
  - `GET /api/v1/ready`: Readiness check verifying PostgreSQL (`SELECT 1`), Redis (`PING`), and FastAPI health status.
- **Resilience Patterns**:
  - HTTP calls to FastAPI enforce explicit timeouts (`5000ms`), bounded retries for idempotent reads/deterministic grading, and circuit-friendly error mapping.
  - Graceful shutdown (`SIGINT`/`SIGTERM`) drains Express HTTP connections, closes BullMQ workers cleanly, and disconnects Prisma/Redis.
