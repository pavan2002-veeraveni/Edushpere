from fastapi import APIRouter, Depends, Header

from app.analytics.engine import (
    compute_at_risk_learners,
    compute_cohort_performance,
    compute_course_completion,
    compute_learner_progress,
)
from app.core.security import verify_internal_token
from app.schemas.analytics import (
    AtRiskRequest,
    AtRiskResponse,
    CohortPerformanceRequest,
    CohortPerformanceResponse,
    CourseCompletionRequest,
    CourseCompletionResponse,
    LearnerProgressRequest,
    LearnerProgressResponse,
)
from app.services.coordinator import run_timed

router = APIRouter(
    prefix="/internal/v1/analytics",
    tags=["Analytics"],
    dependencies=[Depends(verify_internal_token)],
)


@router.post("/course-completion", response_model=CourseCompletionResponse)
def course_completion_endpoint(
    payload: CourseCompletionRequest,
    x_correlation_id: str | None = Header(default=None),
) -> CourseCompletionResponse:
    return run_timed(
        "compute_course_completion",
        x_correlation_id,
        lambda: compute_course_completion(payload),
    )


@router.post("/learner-progress", response_model=LearnerProgressResponse)
def learner_progress_endpoint(
    payload: LearnerProgressRequest,
    x_correlation_id: str | None = Header(default=None),
) -> LearnerProgressResponse:
    return run_timed(
        "compute_learner_progress",
        x_correlation_id,
        lambda: compute_learner_progress(payload),
    )


@router.post("/cohort-performance", response_model=CohortPerformanceResponse)
def cohort_performance_endpoint(
    payload: CohortPerformanceRequest,
    x_correlation_id: str | None = Header(default=None),
) -> CohortPerformanceResponse:
    return run_timed(
        "compute_cohort_performance",
        x_correlation_id,
        lambda: compute_cohort_performance(payload),
    )


@router.post("/at-risk", response_model=AtRiskResponse)
def at_risk_endpoint(
    payload: AtRiskRequest,
    x_correlation_id: str | None = Header(default=None),
) -> AtRiskResponse:
    return run_timed(
        "compute_at_risk_learners",
        x_correlation_id,
        lambda: compute_at_risk_learners(payload),
    )
