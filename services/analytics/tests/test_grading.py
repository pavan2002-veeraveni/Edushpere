import time


def test_internal_auth_required(client):
    res = client.post(
        "/internal/v1/grading/mcq",
        json={
            "attempt_id": "att-1",
            "passing_score_pct": 70,
            "questions": [
                {
                    "question_id": "q1",
                    "question_type": "SINGLE_CHOICE",
                    "points": 10,
                    "correct_option_ids": ["o1"],
                }
            ],
            "answers": [{"question_id": "q1", "selected_option_ids": ["o1"]}],
        },
    )
    assert res.status_code == 401


def test_deterministic_mcq_grading_exact_and_partial(client, auth_headers):
    payload = {
        "attempt_id": "att-101",
        "passing_score_pct": 65.0,
        "questions": [
            {
                "question_id": "q1",
                "question_type": "SINGLE_CHOICE",
                "points": 10,
                "correct_option_ids": ["opt-a"],
                "partial_credit": False,
            },
            {
                "question_id": "q2",
                "question_type": "MULTIPLE_CHOICE",
                "points": 10,
                "correct_option_ids": ["opt-1", "opt-2"],
                "partial_credit": True,
            },
            {
                "question_id": "q3",
                "question_type": "TRUE_FALSE",
                "points": 5,
                "correct_option_ids": ["true"],
                "partial_credit": False,
            },
        ],
        "answers": [
            {"question_id": "q1", "selected_option_ids": ["opt-a"]},
            {"question_id": "q2", "selected_option_ids": ["opt-1"]},
            {"question_id": "q3", "selected_option_ids": ["false"]},
        ],
    }

    res = client.post("/internal/v1/grading/mcq", json=payload, headers=auth_headers)
    assert res.status_code == 200
    body = res.json()
    assert body["raw_score"] == 15.0
    assert body["max_score"] == 25.0
    assert body["percentage"] == 60.0
    assert body["passed"] is False
    assert body["correct_count"] == 1


def test_mcq_grading_benchmark_500_questions(client, auth_headers):
    questions = [
        {
            "question_id": f"q-{i}",
            "question_type": "SINGLE_CHOICE",
            "points": 2,
            "correct_option_ids": ["opt-1"],
        }
        for i in range(500)
    ]
    answers = [{"question_id": f"q-{i}", "selected_option_ids": ["opt-1"]} for i in range(500)]
    start = time.perf_counter()
    res = client.post(
        "/internal/v1/grading/mcq",
        json={"attempt_id": "bench-1", "passing_score_pct": 70, "questions": questions, "answers": answers},
        headers=auth_headers,
    )
    elapsed_ms = (time.perf_counter() - start) * 1000
    assert res.status_code == 200
    assert res.json()["percentage"] == 100.0
    assert elapsed_ms < 1000


def test_rubric_score_aggregation_and_validation(client, auth_headers):
    res = client.post(
        "/internal/v1/grading/rubric",
        json={
            "submission_id": "sub-1",
            "passing_score_pct": 70,
            "assignment_max_score": 100,
            "criteria": [
                {"criterion_id": "c1", "title": "Architecture", "max_points": 40, "weight": 1.5, "points_awarded": 36},
                {"criterion_id": "c2", "title": "Testing", "max_points": 30, "weight": 1.0, "points_awarded": 27},
            ],
        },
        headers=auth_headers,
    )
    assert res.status_code == 200
    data = res.json()
    # Weighted: (36*1.5 + 27*1.0) / (40*1.5 + 30*1.0) = 81 / 90 = 90.0%
    assert data["percentage"] == 90.0
    assert data["scaled_score"] == 90.0
    assert data["passed"] is True

    invalid = client.post(
        "/internal/v1/grading/rubric",
        json={
            "submission_id": "sub-bad",
            "criteria": [
                {"criterion_id": "c1", "title": "Overflow", "max_points": 10, "weight": 1.0, "points_awarded": 12},
            ],
        },
        headers=auth_headers,
    )
    assert invalid.status_code == 422
