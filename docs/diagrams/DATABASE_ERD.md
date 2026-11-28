# Database Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ USER_ROLES : assigned
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : linked
    USERS ||--o{ USER_SESSIONS : owns
    USER_SESSIONS ||--o{ REFRESH_TOKENS : issues

    COURSE_CATEGORIES ||--o{ COURSES : classifies
    COURSES ||--o{ COURSE_VERSIONS : snapshots
    COURSES ||--o{ COURSE_AUTHORS : authored_by
    COURSES ||--o{ COURSE_INSTRUCTORS : taught_by
    COURSES ||--o{ COURSE_PREREQUISITES : requires
    COURSES ||--o{ TOPICS : contains
    TOPICS ||--o{ LESSONS : contains
    LESSONS ||--o{ LESSON_RESOURCES : links
    LESSONS ||--o{ LESSON_ATTACHMENTS : stores

    USERS ||--o{ ENROLLMENTS : enrolls
    COURSES ||--o{ ENROLLMENTS : receives
    ENROLLMENTS ||--|| COURSE_PROGRESS : summarizes
    ENROLLMENTS ||--o{ LESSON_PROGRESS : tracks
    LESSONS ||--o{ LESSON_PROGRESS : measured_in

    COURSES ||--o{ ASSESSMENTS : evaluates
    ASSESSMENTS ||--o{ ASSESSMENT_VERSIONS : versions
    ASSESSMENTS ||--|| ASSESSMENT_POLICIES : governed_by
    ASSESSMENT_VERSIONS ||--o{ ASSESSMENT_QUESTIONS : binds
    QUESTIONS ||--o{ ASSESSMENT_QUESTIONS : included_in
    QUESTIONS ||--o{ QUESTION_OPTIONS : has
    ASSESSMENT_VERSIONS ||--o{ ASSESSMENT_ATTEMPTS : attempted_via
    ENROLLMENTS ||--o{ ASSESSMENT_ATTEMPTS : submits
    ASSESSMENT_ATTEMPTS ||--o{ ATTEMPT_ANSWERS : records
    ASSESSMENT_ATTEMPTS ||--|| ASSESSMENT_RESULTS : produces

    COURSES ||--o{ ASSIGNMENTS : assigns
    ASSIGNMENTS ||--o| ASSIGNMENT_RUBRICS : evaluated_with
    ASSIGNMENT_RUBRICS ||--o{ RUBRIC_CRITERIA : defines
    ASSIGNMENTS ||--o{ ASSIGNMENT_SUBMISSIONS : receives
    ENROLLMENTS ||--o{ ASSIGNMENT_SUBMISSIONS : submits
    ASSIGNMENT_SUBMISSIONS ||--o{ SUBMISSION_FILES : attaches
    ASSIGNMENT_SUBMISSIONS ||--o{ RUBRIC_SCORES : scored_by
    ASSIGNMENT_SUBMISSIONS ||--o{ FEEDBACK : receives
    ENROLLMENTS ||--o{ GRADES : earns

    ENROLLMENTS ||--o| CERTIFICATES : awarded
    CERTIFICATE_TEMPLATES ||--o{ CERTIFICATES : formats
    CERTIFICATES ||--o{ CERTIFICATE_VERIFICATIONS : audited_by

    USERS ||--o{ NOTIFICATIONS : notified
    COURSES ||--o{ COURSE_CHANGE_HISTORY : logs
    COURSE_VERSIONS ||--o{ CONTENT_REVIEW_RECORDS : reviewed
    USERS ||--o{ AUDIT_LOGS : acts
```
