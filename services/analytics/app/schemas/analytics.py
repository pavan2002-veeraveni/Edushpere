from pydantic import BaseModel, Field


class LessonCompletionMetricInput(BaseModel):
    lesson_id: str
    title: str
    topic_title: str
    sort_order: int
    started_count: int = Field(..., ge=0)
    completed_count: int = Field(..., ge=0)
    avg_watch_seconds: float = Field(0.0, ge=0.0)


class EnrollmentMetricInput(BaseModel):
    enrollment_id: str
    user_id: str
    cohort_code: str | None = None
    status: str
    progress_pct: float = Field(..., ge=0.0, le=100.0)
    assessment_avg: float | None = Field(default=None, ge=0.0, le=100.0)
    assignment_avg: float | None = Field(default=None, ge=0.0, le=100.0)
    days_since_last_activity: int = Field(0, ge=0)
    failed_attempts: int = Field(0, ge=0)
    missed_deadlines: int = Field(0, ge=0)


class CourseCompletionRequest(BaseModel):
    course_id: str
    course_title: str
    enrollments: list[EnrollmentMetricInput] = Field(default_factory=list)
    lessons: list[LessonCompletionMetricInput] = Field(default_factory=list)


class LessonFunnelItem(BaseModel):
    lesson_id: str
    title: str
    topic_title: str
    sort_order: int
    started_count: int
    completed_count: int
    completion_rate_pct: float
    drop_off_pct: float
    avg_watch_seconds: float


class CourseCompletionResponse(BaseModel):
    course_id: str
    course_title: str
    total_enrollments: int
    active_enrollments: int
    completed_enrollments: int
    completion_rate_pct: float
    avg_progress_pct: float
    median_progress_pct: float
    avg_assessment_score_pct: float | None
    lesson_funnel: list[LessonFunnelItem]


class LearnerCourseSnapshot(BaseModel):
    course_id: str
    course_title: str
    progress_pct: float = Field(..., ge=0.0, le=100.0)
    completed_lessons: int = Field(..., ge=0)
    total_required_lessons: int = Field(..., ge=0)
    assessment_avg: float | None = Field(default=None, ge=0.0, le=100.0)
    assignment_avg: float | None = Field(default=None, ge=0.0, le=100.0)
    total_study_seconds: int = Field(0, ge=0)
    days_since_last_activity: int = Field(0, ge=0)


class LearnerProgressRequest(BaseModel):
    learner_id: str
    learner_name: str
    courses: list[LearnerCourseSnapshot] = Field(default_factory=list)
    recent_assessment_scores: list[float] = Field(default_factory=list)


class LearnerProgressResponse(BaseModel):
    learner_id: str
    learner_name: str
    enrolled_courses: int
    completed_courses: int
    overall_progress_pct: float
    overall_mastery_pct: float | None
    total_study_hours: float
    score_trend_delta: float
    engagement_band: str


class CohortPerformanceRequest(BaseModel):
    cohort_id: str
    enrollments: list[EnrollmentMetricInput] = Field(default_factory=list)


class CohortPerformanceResponse(BaseModel):
    cohort_id: str
    learner_count: int
    completion_rate_pct: float
    avg_progress_pct: float
    mean_score_pct: float | None
    median_score_pct: float | None
    std_dev_score_pct: float | None
    p25_score_pct: float | None
    p75_score_pct: float | None
    score_bands: dict[str, int]


class AtRiskRequest(BaseModel):
    course_id: str | None = None
    enrollments: list[EnrollmentMetricInput] = Field(default_factory=list)


class AtRiskLearnerItem(BaseModel):
    enrollment_id: str
    user_id: str
    cohort_code: str | None
    risk_score: int
    risk_level: str
    reasons: list[str]
    progress_pct: float
    days_since_last_activity: int


class AtRiskResponse(BaseModel):
    course_id: str | None
    evaluated_count: int
    at_risk_count: int
    high_risk_count: int
    medium_risk_count: int
    learners: list[AtRiskLearnerItem]
