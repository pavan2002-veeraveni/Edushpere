from fastapi import APIRouter, Depends, Header

from app.core.security import verify_internal_token
from app.processors.grading import aggregate_rubric_scores, grade_mcq_attempt
from app.schemas.grading import (
    MCQGradingRequest,
    MCQGradingResponse,
    RubricAggregationRequest,
    RubricAggregationResponse,
)
from app.services.coordinator import run_timed

router = APIRouter(
    prefix="/internal/v1/grading",
    tags=["Grading"],
    dependencies=[Depends(verify_internal_token)],
)


@router.post("/mcq", response_model=MCQGradingResponse)
def grade_mcq_endpoint(
    payload: MCQGradingRequest,
    x_correlation_id: str | None = Header(default=None),
) -> MCQGradingResponse:
    return run_timed("grade_mcq_attempt", x_correlation_id, lambda: grade_mcq_attempt(payload))


@router.post("/rubric", response_model=RubricAggregationResponse)
def aggregate_rubric_endpoint(
    payload: RubricAggregationRequest,
    x_correlation_id: str | None = Header(default=None),
) -> RubricAggregationResponse:
    return run_timed(
        "aggregate_rubric_scores",
        x_correlation_id,
        lambda: aggregate_rubric_scores(payload),
    )
