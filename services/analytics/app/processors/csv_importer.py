import io
import re
from typing import Any

import pandas as pd

from app.schemas.processors import (
    CSVImportType,
    CSVImportValidateRequest,
    CSVImportValidateResponse,
    CSVValidationIssue,
)

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")

REQUIRED_COLUMNS: dict[CSVImportType, list[str]] = {
    CSVImportType.QUESTIONS: ["prompt", "question_type", "points", "options", "correct_labels"],
    CSVImportType.ENROLLMENTS: ["email", "cohort_code"],
    CSVImportType.LESSONS: ["topic_title", "lesson_title", "lesson_type", "duration_seconds", "sort_order"],
}


def validate_csv_import(payload: CSVImportValidateRequest) -> CSVImportValidateResponse:
    """Parse and validate CSV rows using Pandas with explicit field-level diagnostics."""
    issues: list[CSVValidationIssue] = []
    normalized_records: list[dict[str, Any]] = []

    try:
        df = pd.read_csv(io.StringIO(payload.csv_content), dtype=str, keep_default_na=False)
    except (pd.errors.ParserError, pd.errors.EmptyDataError, ValueError, UnicodeDecodeError) as exc:
        return CSVImportValidateResponse(
            import_type=payload.import_type,
            valid=False,
            total_rows=0,
            valid_rows=0,
            invalid_rows=0,
            issues=[CSVValidationIssue(row_number=0, field="csv", message=f"Malformed CSV: {exc}")],
            normalized_records=[],
        )

    df.columns = [str(col).strip() for col in df.columns]
    required = REQUIRED_COLUMNS[payload.import_type]
    missing_cols = [col for col in required if col not in df.columns]
    if missing_cols:
        return CSVImportValidateResponse(
            import_type=payload.import_type,
            valid=False,
            total_rows=len(df),
            valid_rows=0,
            invalid_rows=len(df),
            issues=[
                CSVValidationIssue(
                    row_number=1,
                    field=col,
                    message=f"Missing required column '{col}'",
                )
                for col in missing_cols
            ],
            normalized_records=[],
        )

    invalid_row_indices: set[int] = set()

    for idx, row in df.iterrows():
        row_num = int(idx) + 2  # 1-based header + 1
        row_dict = {k: str(v).strip() for k, v in row.to_dict().items()}
        row_valid = True

        if payload.import_type == CSVImportType.QUESTIONS:
            prompt = row_dict.get("prompt", "")
            qtype = row_dict.get("question_type", "").upper()
            points_raw = row_dict.get("points", "")
            options_raw = row_dict.get("options", "")
            correct_raw = row_dict.get("correct_labels", "")

            if not prompt:
                issues.append(CSVValidationIssue(row_number=row_num, field="prompt", message="Prompt is required"))
                row_valid = False
            if qtype not in {"SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE"}:
                issues.append(CSVValidationIssue(row_number=row_num, field="question_type", message="Invalid question_type"))
                row_valid = False
            try:
                points = float(points_raw)
                if points <= 0:
                    raise ValueError("must be positive")
            except ValueError:
                issues.append(CSVValidationIssue(row_number=row_num, field="points", message="Points must be > 0"))
                points = 0.0
                row_valid = False

            options = [opt.strip() for opt in options_raw.split("|") if opt.strip()]
            correct_labels = [lbl.strip().upper() for lbl in correct_raw.split("|") if lbl.strip()]
            if len(options) < 2:
                issues.append(CSVValidationIssue(row_number=row_num, field="options", message="Provide at least 2 '|' separated options"))
                row_valid = False
            if not correct_labels:
                issues.append(CSVValidationIssue(row_number=row_num, field="correct_labels", message="Provide at least 1 correct label (A,B,...)"))
                row_valid = False
            if qtype in {"SINGLE_CHOICE", "TRUE_FALSE"} and len(correct_labels) > 1:
                issues.append(CSVValidationIssue(row_number=row_num, field="correct_labels", message="Single choice allows only 1 correct label"))
                row_valid = False

            if row_valid:
                normalized_records.append(
                    {
                        "prompt": prompt,
                        "questionType": qtype,
                        "points": points,
                        "options": [
                            {"label": chr(65 + i), "optionText": text, "isCorrect": chr(65 + i) in correct_labels}
                            for i, text in enumerate(options)
                        ],
                    }
                )

        elif payload.import_type == CSVImportType.ENROLLMENTS:
            email = row_dict.get("email", "").lower()
            cohort_code = row_dict.get("cohort_code", "")
            if not EMAIL_REGEX.match(email):
                issues.append(CSVValidationIssue(row_number=row_num, field="email", message="Invalid email address"))
                row_valid = False
            if not cohort_code:
                issues.append(CSVValidationIssue(row_number=row_num, field="cohort_code", message="cohort_code is required"))
                row_valid = False
            if row_valid:
                normalized_records.append({"email": email, "cohortCode": cohort_code})

        elif payload.import_type == CSVImportType.LESSONS:
            topic_title = row_dict.get("topic_title", "")
            lesson_title = row_dict.get("lesson_title", "")
            lesson_type = row_dict.get("lesson_type", "").upper()
            try:
                duration_seconds = int(row_dict.get("duration_seconds", "0"))
                sort_order = int(row_dict.get("sort_order", "0"))
                if duration_seconds <= 0 or sort_order <= 0:
                    raise ValueError("positive ints required")
            except ValueError:
                issues.append(CSVValidationIssue(row_number=row_num, field="duration_seconds", message="duration_seconds and sort_order must be positive integers"))
                duration_seconds = 0
                sort_order = 0
                row_valid = False

            if not topic_title or not lesson_title:
                issues.append(CSVValidationIssue(row_number=row_num, field="lesson_title", message="topic_title and lesson_title are required"))
                row_valid = False
            if lesson_type not in {"VIDEO", "DOCUMENT", "TEXT", "MIXED"}:
                issues.append(CSVValidationIssue(row_number=row_num, field="lesson_type", message="Invalid lesson_type"))
                row_valid = False

            if row_valid:
                normalized_records.append(
                    {
                        "topicTitle": topic_title,
                        "lessonTitle": lesson_title,
                        "lessonType": lesson_type,
                        "durationSeconds": duration_seconds,
                        "sortOrder": sort_order,
                    }
                )

        if not row_valid:
            invalid_row_indices.add(row_num)

    total_rows = int(len(df))
    invalid_rows = len(invalid_row_indices)
    valid_rows = total_rows - invalid_rows

    return CSVImportValidateResponse(
        import_type=payload.import_type,
        valid=invalid_rows == 0 and total_rows > 0,
        total_rows=total_rows,
        valid_rows=valid_rows,
        invalid_rows=invalid_rows,
        issues=issues,
        normalized_records=normalized_records,
    )
