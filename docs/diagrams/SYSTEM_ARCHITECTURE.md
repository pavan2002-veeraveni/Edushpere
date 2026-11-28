# System Architecture Diagrams

## 1. Overall System Architecture

```mermaid
flowchart TB
    Browser["User Browser\n(Learner / Instructor / Author / Assessor / Admin)"]
    Proxy["Nginx Reverse Proxy\n(TLS Termination / Rate Limit / Routing)"]
    Frontend["Next.js Frontend\napps/frontend (:3000)\nApp Router + TanStack Query"]
    Backend["Express.js Core Backend\napps/backend (:4000)\nREST /api/v1 + RBAC + Business Rules"]
    Worker["BullMQ Background Worker\napps/backend worker\nOutbox + Queues"]
    Analytics["Python FastAPI Service\nservices/analytics (:8000)\nGrading + Pandas/NumPy Analytics"]
    PG[("PostgreSQL 18\nAuthoritative System of Record")]
    Redis[("Redis / Memurai\nQueues + Cache + Locks")]
    Storage[("Private Object & Video Store\nSigned HMAC Access")]
    Sandbox["Sandboxes\nPayment Webhook + Email/ICS"]

    Browser -->|HTTPS| Proxy
    Proxy -->|"/"| Frontend
    Proxy -->|"/api/v1/*"| Backend
    Frontend -->|"REST JSON + Cookies/JWT"| Backend
    Backend -->|Prisma ORM + Transactions| PG
    Backend -->|"X-Internal-Service-Token + Timeout"| Analytics
    Backend -->|Enqueue / Cache| Redis
    Worker -->|Consume Jobs| Redis
    Worker -->|Outbox Relay + State Updates| PG
    Worker -->|Analytics / Batch Prep| Analytics
    Backend -->|Signed URLs / Streams| Storage
    Worker -->|Dispatch Email/ICS| Sandbox
    Sandbox -->|Signed Webhook| Backend
```

## 2. Frontend / Backend / FastAPI Communication Sequence

```mermaid
sequenceDiagram
    actor User
    participant Next as Next.js Frontend
    participant Express as Express API
    participant DB as PostgreSQL
    participant Py as FastAPI Service
    participant Queue as Redis / BullMQ

    User->>Next: Request action (e.g. Submit Assessment)
    Next->>Express: POST /api/v1/attempts/:id/submit (JWT + CSRF)
    Express->>DB: Begin TX, lock & verify IN_PROGRESS attempt
    Express->>Py: POST /internal/v1/grading/mcq (X-Internal-Service-Token)
    Py-->>Express: Deterministic score, item breakdown, pass/fail
    Express->>DB: Persist AttemptAnswers, AssessmentResult, Grade, OutboxEvent
    DB-->>Express: Commit TX
    Express-->>Next: 200 OK (graded summary per policy)
    Next-->>User: Render instant feedback & updated progress
    Queue->>DB: Worker consumes OutboxEvent -> email-notifications / analytics
```
