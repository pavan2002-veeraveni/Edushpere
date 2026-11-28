import hashlib


def test_csv_import_validation_questions_and_errors(client, auth_headers):
    valid_csv = (
        "prompt,question_type,points,options,correct_labels\n"
        '"What is HTTP 401?",SINGLE_CHOICE,5,Unauthorized|Forbidden|Not Found,A\n'
        '"Select ACID props",MULTIPLE_CHOICE,10,Atomicity|Latency|Durability,A|C\n'
    )
    res = client.post(
        "/internal/v1/imports/csv/validate",
        json={"import_type": "QUESTIONS", "csv_content": valid_csv},
        headers=auth_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["valid"] is True
    assert body["valid_rows"] == 2
    assert len(body["normalized_records"][1]["options"]) == 3

    invalid_csv = (
        "prompt,question_type,points,options,correct_labels\n"
        '"Bad row",SINGLE_CHOICE,-5,OnlyOneOption,A|B\n'
    )
    res_bad = client.post(
        "/internal/v1/imports/csv/validate",
        json={"import_type": "QUESTIONS", "csv_content": invalid_csv},
        headers=auth_headers,
    )
    assert res_bad.status_code == 200
    assert res_bad.json()["valid"] is False
    assert res_bad.json()["invalid_rows"] == 1
    assert len(res_bad.json()["issues"]) >= 3


def test_csv_import_validation_enrollments_and_lessons(client, auth_headers):
    enroll_csv = "email,cohort_code\nalice@edusphere.local,COHORT-2026-Q4\nbad-email,\n"
    enr_res = client.post(
        "/internal/v1/imports/csv/validate",
        json={"import_type": "ENROLLMENTS", "csv_content": enroll_csv},
        headers=auth_headers,
    )
    assert enr_res.status_code == 200
    assert enr_res.json()["valid"] is False
    assert enr_res.json()["valid_rows"] == 1
    assert enr_res.json()["invalid_rows"] == 1

    lessons_csv = (
        "topic_title,lesson_title,lesson_type,duration_seconds,sort_order\n"
        "Module 1,Docker Basics,VIDEO,420,1\n"
        "Module 2,Health Checks,TEXT,300,2\n"
    )
    les_res = client.post(
        "/internal/v1/imports/csv/validate",
        json={"import_type": "LESSONS", "csv_content": lessons_csv},
        headers=auth_headers,
    )
    assert les_res.status_code == 200
    assert les_res.json()["valid"] is True
    assert les_res.json()["valid_rows"] == 2

    missing_cols = client.post(
        "/internal/v1/imports/csv/validate",
        json={"import_type": "LESSONS", "csv_content": "wrong_col\nvalue\n"},
        headers=auth_headers,
    )
    assert missing_cols.status_code == 200
    assert missing_cols.json()["valid"] is False


def test_assignment_metadata_validation(client, auth_headers):
    checksum = hashlib.sha256(b"hello world").hexdigest()
    res_ok = client.post(
        "/internal/v1/assignments/metadata",
        json={
            "file_name": "../my report (final).pdf",
            "mime_type": "application/pdf",
            "size_bytes": 2048,
            "sha256_checksum": checksum,
        },
        headers=auth_headers,
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["valid"] is True
    assert ".." not in res_ok.json()["sanitized_file_name"]

    res_bad = client.post(
        "/internal/v1/assignments/metadata",
        json={
            "file_name": "payload.exe",
            "mime_type": "application/x-msdownload",
            "size_bytes": 100,
            "sha256_checksum": "short",
        },
        headers=auth_headers,
    )
    assert res_bad.status_code == 200
    assert res_bad.json()["valid"] is False
    assert len(res_bad.json()["errors"]) >= 3


def test_certificate_preparation_eligibility(client, auth_headers):
    eligible_res = client.post(
        "/internal/v1/certificates/prepare",
        json={
            "user_id": "u1",
            "learner_name": "Maya Lin",
            "learner_email": "maya@edusphere.local",
            "course_id": "c1",
            "course_title": "Distributed Systems",
            "enrollment_id": "enr1",
            "completed_required_lessons": 6,
            "total_required_lessons": 6,
            "assessment_scores_pct": [94.0],
            "assignment_scores_pct": [91.0],
            "passing_score_pct": 70.0,
        },
        headers=auth_headers,
    )
    assert eligible_res.status_code == 200
    data = eligible_res.json()
    assert data["eligible"] is True
    assert data["honors_tier"] == "DISTINCTION"
    assert data["verification_code"].startswith("EDU-2026-")

    ineligible_res = client.post(
        "/internal/v1/certificates/prepare",
        json={
            "user_id": "u1",
            "learner_name": "Maya Lin",
            "learner_email": "maya@edusphere.local",
            "course_id": "c1",
            "course_title": "Distributed Systems",
            "enrollment_id": "enr1",
            "completed_required_lessons": 4,
            "total_required_lessons": 6,
            "assessment_scores_pct": [55.0],
            "assignment_scores_pct": [],
            "passing_score_pct": 70.0,
        },
        headers=auth_headers,
    )
    assert ineligible_res.status_code == 200
    assert ineligible_res.json()["eligible"] is False
    assert len(ineligible_res.json()["reasons"]) == 2
