from enum import StrEnum

from pydantic import BaseModel, Field, model_validator


class QuestionType(StrEnum):
    SINGLE_CHOICE = "SINGLE_CHOICE"
    MULTIPLE_CHOICE = "MULTIPLE_CHOICE"
    TRUE_FALSE = "TRUE_FALSE"


class MCQQuestionSpec(BaseModel):
    question_id: str = Field(..., min_length=1)
    question_type: QuestionType = QuestionType.SINGLE_CHOICE
    points: float = Field(..., gt=0)
    correct_option_ids: list[str] = Field(..., min_length=1)
    partial_credit: bool = False


class MCQAnswerSubmission(BaseModel):
    question_id: str = Field(..., min_length=1)
    selected_option_ids: list[str] = Field(default_factory=list)


class MCQGradingRequest(BaseModel):
    attempt_id: str = Field(..., min_length=1)
    passing_score_pct: float = Field(70.0, ge=0.0, le=100.0)
    questions: list[MCQQuestionSpec] = Field(..., min_length=1)
    answers: list[MCQAnswerSubmission] = Field(default_factory=list)


class MCQQuestionResult(BaseModel):
    question_id: str
    is_correct: bool
    points_earned: float
    max_points: float
    selected_option_ids: list[str]


class MCQGradingResponse(BaseModel):
    attempt_id: str
    raw_score: float
    max_score: float
    percentage: float
    passed: bool
    correct_count: int
    total_questions: int
    item_results: list[MCQQuestionResult]


class RubricCriterionInput(BaseModel):
    criterion_id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    max_points: float = Field(..., gt=0)
    weight: float = Field(1.0, gt=0)
    points_awarded: float = Field(..., ge=0)

    @model_validator(mode="after")
    def validate_awarded_le_max(self) -> "RubricCriterionInput":
        if self.points_awarded > self.max_points:
            raise ValueError(
                f"points_awarded ({self.points_awarded}) cannot exceed max_points ({self.max_points}) for criterion {self.criterion_id}"
            )
        return self


class RubricAggregationRequest(BaseModel):
    submission_id: str = Field(..., min_length=1)
    passing_score_pct: float = Field(70.0, ge=0.0, le=100.0)
    assignment_max_score: float = Field(100.0, gt=0)
    criteria: list[RubricCriterionInput] = Field(..., min_length=1)


class RubricCriterionBreakdown(BaseModel):
    criterion_id: str
    title: str
    points_awarded: float
    max_points: float
    weight: float
    weighted_contribution_pct: float


class RubricAggregationResponse(BaseModel):
    submission_id: str
    raw_weighted_score: float
    max_weighted_score: float
    scaled_score: float
    assignment_max_score: float
    percentage: float
    passed: bool
    breakdown: list[RubricCriterionBreakdown]
