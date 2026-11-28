# Core Workflow Data Flows

## 1. Authentication & Refresh Token Rotation

```mermaid
sequenceDiagram
    participant Client
    participant API as Express Auth
    participant DB as PostgreSQL

    Client->>API: POST /api/v1/auth/login
    API->>DB: Verify user & bcrypt/argon2 hash
    API->>DB: Create UserSession + RefreshToken(familyId)
    API-->>Client: Access JWT + Refresh JWT + CSRF Token

    Client->>API: POST /api/v1/auth/refresh
    API->>DB: Lookup RefreshToken by SHA-256 hash
    alt Token already revoked/rotated (Reuse Detected)
        API->>DB: Revoke entire token family & UserSession
        API-->>Client: 401 REFRESH_TOKEN_REUSE_DETECTED
    else Valid unrevoked token
        API->>DB: Mark old token rotated, issue new RefreshToken in same family
        API-->>Client: New Access JWT + New Refresh JWT
    end
```

## 2. Enrollment, Sequential Learning & Assessment Flow

```mermaid
flowchart LR
    A[Browse Course Catalog] --> B{Prerequisites & Payment Met?}
    B -- No --> C[403 / 402 Blocked with Reason]
    B -- Yes --> D[TX: Create Enrollment + CourseProgress]
    D --> E[Access Topic 1 / Lesson 1]
    E --> F[Record Lesson Progress]
    F --> G{Previous Required Lessons Complete?}
    G -- No --> H[403 LESSON_LOCKED]
    G -- Yes --> I[Unlock Next Lesson / Assessment]
    I --> J{Within Deadline & Attempt Limit?}
    J -- No --> K[403 / 409 Policy Rejected]
    J -- Yes --> L[TX: Start Attempt without Answer Keys]
    L --> M[Submit Answers -> FastAPI Grade -> Persist Result & Grade]
```

## 3. Assignment Grading & Certificate Issuance Flow

```mermaid
flowchart TD
    S1[Learner Uploads Submission] --> S2[Validate MIME, Size, Enrollment]
    S2 --> S3[Store Private File + Enqueue assignment-processing]
    S3 --> S4[Assessor Scores Rubric Criteria]
    S4 --> S5[FastAPI Aggregates Weighted Rubric Score]
    S5 --> S6[Persist RubricScores, Grade, Feedback, AuditLog]
    S6 --> C1[Evaluate Certificate Eligibility]
    C1 --> C2{Lessons + Assessments + Assignments Passed?}
    C2 -- No --> C3[409 CERTIFICATE_NOT_ELIGIBLE]
    C2 -- Yes --> C4[Generate Verification Code + Issue Certificate + Outbox Email]
```
