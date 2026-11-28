export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "EduSphere LMS REST API",
    version: "1.0.0",
    description:
      "Authoritative Learning Management, Course Authoring, Assessment, Rubric Grading, Certificate Verification, and Analytics API."
  },
  servers: [
    { url: "http://localhost:4000/api/v1", description: "Local Development" },
    { url: "https://edusphere.example.com/api/v1", description: "Production" }
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT"
      }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/health": { get: { tags: ["Health"], summary: "Liveness probe", responses: { "200": { description: "OK" } } } },
    "/ready": { get: { tags: ["Health"], summary: "Readiness probe (PG, Redis, FastAPI)", responses: { "200": { description: "Ready" }, "503": { description: "Degraded" } } } },
    "/auth/register": { post: { tags: ["Auth"], summary: "Register learner account", responses: { "201": { description: "Registered" }, "409": { description: "Email exists" } } } },
    "/auth/login": { post: { tags: ["Auth"], summary: "Login with email and password", responses: { "200": { description: "Authenticated" }, "401": { description: "Invalid credentials" } } } },
    "/auth/refresh": { post: { tags: ["Auth"], summary: "Rotate refresh token (revokes family on replay)", responses: { "200": { description: "Tokens rotated" }, "401": { description: "Reuse detected or invalid" } } } },
    "/auth/logout": { post: { tags: ["Auth"], summary: "Revoke current session & refresh tokens", responses: { "200": { description: "Logged out" } } } },
    "/users/me": { get: { tags: ["Users"], summary: "Current authenticated profile & roles", responses: { "200": { description: "User profile" } } } },
    "/courses": {
      get: { tags: ["Courses"], summary: "List/filter courses", responses: { "200": { description: "Course list" } } },
      post: { tags: ["Courses"], summary: "Create draft course", responses: { "201": { description: "Created" } } }
    },
    "/courses/{id}": {
      get: { tags: ["Courses"], summary: "Get course details & syllabus", responses: { "200": { description: "Course detail" } } },
      patch: { tags: ["Courses"], summary: "Update course metadata", responses: { "200": { description: "Updated" } } }
    },
    "/courses/{id}/publish": { post: { tags: ["Courses"], summary: "Publish course & snapshot version", responses: { "200": { description: "Published" } } } },
    "/courses/{courseId}/topics": {
      get: { tags: ["Topics"], summary: "List course topics", responses: { "200": { description: "Topics" } } },
      post: { tags: ["Topics"], summary: "Create course topic", responses: { "201": { description: "Created" } } }
    },
    "/topics/{topicId}/lessons": {
      get: { tags: ["Lessons"], summary: "List topic lessons", responses: { "200": { description: "Lessons" } } },
      post: { tags: ["Lessons"], summary: "Create lesson", responses: { "201": { description: "Created" } } }
    },
    "/lessons/{id}": { get: { tags: ["Lessons"], summary: "Get lesson content & signed video/file URLs (enforces sequential unlock)", responses: { "200": { description: "Lesson payload" }, "403": { description: "Locked or unenrolled" } } } },
    "/courses/{courseId}/enroll": { post: { tags: ["Enrollments"], summary: "Enroll in course (validates prerequisites & payment)", responses: { "201": { description: "Enrolled" }, "409": { description: "Duplicate enrollment" } } } },
    "/enrollments/me": { get: { tags: ["Enrollments"], summary: "List learner enrollments", responses: { "200": { description: "Enrollments" } } } },
    "/courses/{courseId}/progress": { get: { tags: ["Progress"], summary: "Get course & lesson progress states", responses: { "200": { description: "Progress" } } } },
    "/lessons/{lessonId}/progress": { post: { tags: ["Progress"], summary: "Persist lesson watch/completion progress", responses: { "200": { description: "Updated progress" } } } },
    "/courses/{courseId}/assessments": { post: { tags: ["Assessments"], summary: "Create assessment & policy", responses: { "201": { description: "Created" } } } },
    "/assessments/{id}": { get: { tags: ["Assessments"], summary: "Get assessment (answer keys stripped for learners)", responses: { "200": { description: "Assessment" } } } },
    "/assessments/{id}/attempts": { post: { tags: ["Attempts"], summary: "Start transactional assessment attempt", responses: { "201": { description: "Attempt started" }, "409": { description: "Attempt limit exceeded" } } } },
    "/attempts/{id}/submit": { post: { tags: ["Attempts"], summary: "Submit answers & grade deterministically via FastAPI", responses: { "200": { description: "Graded" }, "409": { description: "Duplicate submission" } } } },
    "/courses/{courseId}/assignments": { post: { tags: ["Assignments"], summary: "Create assignment & rubric", responses: { "201": { description: "Created" } } } },
    "/assignments/{id}/submissions": { post: { tags: ["Submissions"], summary: "Upload assignment submission", responses: { "201": { description: "Submitted" }, "409": { description: "Duplicate submission" } } } },
    "/submissions/{id}/grade": { post: { tags: ["Grading"], summary: "Grade submission with rubric aggregation & feedback", responses: { "200": { description: "Graded" } } } },
    "/grades/me": { get: { tags: ["Grading"], summary: "Get learner grade ledger", responses: { "200": { description: "Grades" } } } },
    "/courses/{courseId}/certificates/issue": { post: { tags: ["Certificates"], summary: "Evaluate server-side eligibility & issue certificate", responses: { "201": { description: "Issued" }, "409": { description: "Not eligible" } } } },
    "/certificates/verify/{verificationCode}": { get: { tags: ["Certificates"], summary: "Public certificate verification", responses: { "200": { description: "Valid certificate" }, "404": { description: "Invalid code" } } } },
    "/analytics/courses/{courseId}": { get: { tags: ["Analytics"], summary: "Course completion & funnel analytics", responses: { "200": { description: "Analytics" } } } },
    "/analytics/at-risk": { get: { tags: ["Analytics"], summary: "At-risk learner indicators", responses: { "200": { description: "At-risk report" } } } },
    "/integrations/payments/checkout": { post: { tags: ["Integrations"], summary: "Create paid-course sandbox checkout", responses: { "201": { description: "Checkout created" } } } },
    "/integrations/payments/webhook": { post: { tags: ["Integrations"], summary: "HMAC-signed payment webhook handler", responses: { "200": { description: "Processed" } } } }
  }
};
