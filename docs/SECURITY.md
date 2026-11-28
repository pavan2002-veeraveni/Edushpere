# EduSphere Security Architecture & Controls

## 1. Threat Model & Critical Security Invariants

1. **Zero Answer-Key Leakage**: `question_options.isCorrect` and `questions.explanation` are strictly omitted from learner-facing queries (`GET /assessments/:id`, `POST /assessments/:id/attempts`, `GET /attempts/:id`) until an attempt reaches `GRADED` and `assessment_policies.showCorrectAfterSubmit` is `true`.
2. **No Direct Client Grade Mutation**: Learners cannot supply scores, grades, or certificate statuses. Grading endpoints (`POST /submissions/:id/grade`, `POST /attempts/:id/re-evaluate`) enforce `ASSESSOR` / `INSTRUCTOR` / `ADMIN` roles plus course/submission assignment checks.
3. **Server-Enforced Progression**: Sequential lesson unlocking, course prerequisites, attempt limits, deadlines, and certificate eligibility are computed strictly in Express service transactions against PostgreSQL state.
4. **Anti-IDOR & Resource Ownership**:
   - Never trust `userId` from request bodies or query strings for ownership decisions; always derive actor identity from verified `req.user.id`.
   - Every resource service verifies ownership (`enrollment.userId === req.user.id`, `courseInstructors`/`courseAuthors` membership, or `submission.assignedAssessorId === req.user.id`) unless actor has `ADMIN` authority.
5. **Private Storage & Signed Access**:
   - Uploaded assignment submissions, lesson attachments, and lesson video assets are stored outside public static directories (`storage/objects`) and served only through HMAC-SHA256 signed, expiring tokens bound to `(resourceId, userId, expiresAt)`.

---

## 2. Authentication, Password & Session Controls

- **Password Hashing**: `bcryptjs` (cost factor 12 in prod/dev, fast valid cost in unit tests when explicitly configured) — never plaintext, never returned in API payloads.
- **JWT + Refresh Token Rotation**:
  - Access token: short-lived (`15m`), signed with `JWT_ACCESS_SECRET`.
  - Refresh token: (`7d`), signed with `JWT_REFRESH_SECRET`, stored in `refresh_tokens` as SHA-256 digest with `familyId`.
  - Replay detection: Presenting an already-rotated/revoked refresh token immediately revokes all tokens sharing that `familyId` and marks the parent `UserSession` revoked.
- **CSRF Defense**: When cookie transport (`edusphere_access` / `edusphere_refresh`) is active, state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify double-submit `X-CSRF-Token` matching the `edusphere_csrf` cookie (excluding public auth endpoints `/auth/login`, `/auth/register`, `/auth/refresh` and webhook endpoints verified by HMAC signature).
- **Rate Limiting & Secure Headers**:
  - `helmet` security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, strict `CSP`).
  - Strict CORS allowlist (`CORS_ORIGIN`).
  - `express-rate-limit` tiered limits: strict brute-force throttling on `/auth/*` and global API rate protection.

---

## 3. RBAC Matrix

| Capability | `LEARNER` | `COURSE_AUTHOR` | `INSTRUCTOR` | `ASSESSOR` | `ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Browse published courses | Yes | Yes | Yes | Yes | Yes |
| Enroll & view own lessons/progress | Yes | Own/Preview | Own/Preview | No | Yes |
| Start & submit own assessment attempts | Yes (enrolled) | No | No | No | No |
| Submit own assignments | Yes (enrolled) | No | No | No | No |
| Create/edit assigned courses, topics, lessons | No | Assigned | Assigned | No | Yes |
| Publish course | No | With `canPublish` | Assigned | No | Yes |
| Grade assigned submissions & rubric scores | No | No | Assigned courses | Assigned submissions | Yes |
| View course/cohort/at-risk analytics | Own progress | Own courses | Assigned courses | No | All |
| Issue eligible certificates | Self (if eligible) | No | No | No | Any eligible |
| Manage users, roles, audit logs, DLQ jobs | No | No | No | No | Yes |

---

## 4. Service-to-Service & Webhook Security

- **Express ↔ FastAPI**: Authenticated via constant-time verified `X-Internal-Service-Token` shared secret, strict request timeout (`5000ms`), and `X-Correlation-Id` tracing.
- **Payment Webhooks**: Authenticated via `X-EduSphere-Signature: t=<unix_ts>,v1=<hmac_sha256>` with 5-minute timestamp tolerance and idempotent `webhook_events (provider, externalEventId)` unique deduplication.
- **Secrets Management**: All secrets injected via environment variables; `.env` is gitignored and `.env.example` contains placeholders only.
