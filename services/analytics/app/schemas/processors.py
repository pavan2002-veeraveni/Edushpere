from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class CSVImportType(StrEnum):
    QUESTIONS = "QUESTIONS"
    ENROLLMENTS = "ENROLLMENTS"
    LESSONS = "LESSONS"


class CSVImportValidateRequest(BaseModel):
    import_type: CSVImportType
    csv_content: str = Field(..., min_length=1)


class CSVValidationIssue(BaseModel):
    row_number: int
    field: str
    message: str


class CSVImportValidateResponse(BaseModel):
    import_type: CSVImportType
    valid: bool
    total_rows: int
    valid_rows: int
    invalid_rows: int
    issues: list[CSVValidationIssue]
    normalized_records: list[dict[str, Any]]


class AssignmentMetadataRequest(BaseModel):
    file_name: str = Field(..., min_length=1, max_length=255)
    mime_type: str = Field(..., min_length=3)
    size_bytes: int = Field(..., ge=0)
    max_file_size_bytes: int = Field(10485760, gt=0)
    allowed_mime_types: list[str] = Field(
        default_factory=lambda: ["application/pdf", "text/plain", "text/markdown", "application/zip"]
    )
    sha256_checksum: str = Field(..., min_length=1)


class AssignmentMetadataResponse(BaseModel):
    valid: bool
    sanitized_file_name: str
    extension: str
    mime_type: str
    size_bytes: int
    checksum_verified_format: bool
    warnings: list[str]
    errors: list[str]


class CertificatePrepRequest(BaseModel):
    user_id: str
    learner_name: str
    learner_email: str
    course_id: str
    course_title: str
    enrollment_id: str
    completed_required_lessons: int = Field(..., ge=0)
    total_required_lessons: int = Field(..., ge=0)
    assessment_scores_pct: list[float] = Field(default_factory=list)
    assignment_scores_pct: list[float] = Field(default_factory=list)
    passing_score_pct: float = Field(70.0, ge=0.0, le=100.0)
    issued_year: int = 2026


class CertificatePrepResponse(BaseModel):
    eligible: bool
    reasons: list[str]
    final_score_pct: float
    honors_tier: str
    verification_code: str
    payload: dict[str, Any]
