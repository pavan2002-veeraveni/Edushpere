# EduSphere EdTech Integrations Guide (Assessment 08)

## Sandbox vs Mock vs Production Distinction

| Integration | Local / CI Mode | Implementation Details | Production Target |
| :--- | :--- | :--- | :--- |
| **Object Storage** | **Local Signed Sandbox** | Stores uploaded assignment artifacts & lesson attachments inside private `storage/objects` directory; generates expiring HMAC-SHA256 download URLs (`/api/v1/integrations/files/download?token=...`) so private objects have zero predictable public URLs. | AWS S3 / Cloudflare R2 / GCS presigned URLs |
| **Video Hosting** | **Token-Gated Sandbox Stream** | Generates 30-minute HMAC playback tokens bound to `(userId, video:lessonId)`; `/api/v1/integrations/video/stream/:lessonId` verifies token signature, expiration, and active DB enrollment before serving stream manifest or MP4 bytes. | Cloudflare Stream / Mux / S3 HLS signed cookies |
| **Email & Calendar** | **Local Sandbox (`JSON` + `.ics`)** | BullMQ `email-notifications` worker writes structured JSON emails and RFC 5545 `.ics` calendar invites to `storage/sandbox-mail` and persists in-app `notifications` rows. | Postmark / AWS SES / SendGrid SMTP + ICS |
| **Payment Gateway** | **Deterministic Webhook Sandbox** | `POST /api/v1/integrations/payments/checkout` creates a paid checkout session and returns deterministic HMAC-SHA256 `X-EduSphere-Signature` test simulation parameters. `POST /api/v1/integrations/payments/webhook` validates signature, enforces 5-minute replay window, deduplicates via `webhook_events (provider, externalEventId)`, and activates enrollment transactionally. **No real payments are processed.** | Stripe Checkout + signed webhook endpoint |

## Reliability & Failure Controls

- **Timeouts**: Python FastAPI calls enforce `ANALYTICS_TIMEOUT_MS=5000` using `AbortSignal.timeout`.
- **Retries & Backoff**:
  - BullMQ queues retry failed jobs up to 4 times with exponential backoff (`1000ms` base delay) and move permanently failed jobs to `DEAD_LETTER` status in `background_job_records`.
  - Express `analyticsClient` performs bounded retries (2 attempts) only on idempotent computations.
- **Idempotency**:
  - `outbox_events.idempotency_key` unique constraint prevents duplicate event publication.
  - `webhook_events (provider, external_event_id)` unique constraint ensures replayed webhooks return `200 { idempotentDuplicate: true }` without double-enrolling.
