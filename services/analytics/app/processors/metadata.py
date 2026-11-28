import hashlib
import os
import re

from app.schemas.processors import (
    AssignmentMetadataRequest,
    AssignmentMetadataResponse,
    CertificatePrepRequest,
    CertificatePrepResponse,
)

HEX_SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
BLOCKED_EXTENSIONS = {".exe", ".bat", ".cmd", ".sh", ".ps1", ".dll", ".msi", ".js"}


def process_assignment_metadata(payload: AssignmentMetadataRequest) -> AssignmentMetadataResponse:
    """Validate uploaded submission metadata, sanitize filename, and reject unsafe artifacts."""
    errors: list[str] = []
    warnings: list[str] = []

    base_name = os.path.basename(payload.file_name)
    sanitized = re.sub(r"[^A-Za-z0-9._-]", "_", base_name)
    _, ext = os.path.splitext(sanitized.lower())

    if ext in BLOCKED_EXTENSIONS:
        errors.append(f"Executable or script extension '{ext}' is forbidden.")
    if payload.mime_type not in payload.allowed_mime_types:
        errors.append(f"MIME type '{payload.mime_type}' is not in allowed types.")
    if payload.size_bytes <= 0:
        errors.append("File cannot be empty (0 bytes).")
    if payload.size_bytes > payload.max_file_size_bytes:
        errors.append(
            f"File size ({payload.size_bytes} bytes) exceeds maximum ({payload.max_file_size_bytes} bytes)."
        )

    checksum_valid = bool(HEX_SHA256_RE.match(payload.sha256_checksum))
    if not checksum_valid:
        errors.append("Invalid SHA-256 checksum format.")

    if payload.size_bytes > 5 * 1024 * 1024:
        warnings.append("Large attachment (>5 MB) flagged for async storage verification.")

    return AssignmentMetadataResponse(
        valid=len(errors) == 0,
        sanitized_file_name=sanitized,
        extension=ext,
        mime_type=payload.mime_type,
        size_bytes=payload.size_bytes,
        checksum_verified_format=checksum_valid,
        warnings=warnings,
        errors=errors,
    )


def prepare_certificate_data(payload: CertificatePrepRequest) -> CertificatePrepResponse:
    """Deterministically verify completion eligibility and prepare certificate artifact payload."""
    reasons: list[str] = []

    if payload.total_required_lessons > 0 and payload.completed_required_lessons < payload.total_required_lessons:
        reasons.append(
            f"Completed {payload.completed_required_lessons}/{payload.total_required_lessons} required lessons."
        )

    all_scores = list(payload.assessment_scores_pct) + list(payload.assignment_scores_pct)
    for idx, score in enumerate(payload.assessment_scores_pct, start=1):
        if score < payload.passing_score_pct:
            reasons.append(f"Assessment #{idx} score ({score:.1f}%) is below passing threshold ({payload.passing_score_pct:.1f}%).")
    for idx, score in enumerate(payload.assignment_scores_pct, start=1):
        if score < payload.passing_score_pct:
            reasons.append(f"Assignment #{idx} score ({score:.1f}%) is below passing threshold ({payload.passing_score_pct:.1f}%).")

    final_score_pct = round(sum(all_scores) / len(all_scores), 2) if all_scores else (
        100.0 if payload.completed_required_lessons >= payload.total_required_lessons else 0.0
    )

    if final_score_pct >= 90.0:
        honors_tier = "DISTINCTION"
    elif final_score_pct >= 80.0:
        honors_tier = "MERIT"
    else:
        honors_tier = "STANDARD"

    digest = hashlib.sha256(
        f"{payload.enrollment_id}:{payload.user_id}:{payload.course_id}:{payload.issued_year}".encode()
    ).hexdigest()[:10].upper()
    verification_code = f"EDU-{payload.issued_year}-{digest}"

    eligible = len(reasons) == 0
    certificate_payload = {
        "certificateTitle": "Certificate of Completion",
        "recipientName": payload.learner_name,
        "recipientEmail": payload.learner_email,
        "courseTitle": payload.course_title,
        "courseId": payload.course_id,
        "enrollmentId": payload.enrollment_id,
        "finalScorePct": final_score_pct,
        "honorsTier": honors_tier,
        "verificationCode": verification_code,
        "issuedYear": payload.issued_year,
    }

    return CertificatePrepResponse(
        eligible=eligible,
        reasons=reasons,
        final_score_pct=final_score_pct,
        honors_tier=honors_tier,
        verification_code=verification_code,
        payload=certificate_payload,
    )
