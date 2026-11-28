def test_course_completion_and_funnel_analytics(client, auth_headers):
    res = client.post(
        "/internal/v1/analytics/course-completion",
        json={
            "course_id": "course-1",
            "course_title": "Full-Stack TypeScript",
            "enrollments": [
                {"enrollment_id": "e1", "user_id": "u1", "status": "COMPLETED", "progress_pct": 100.0, "assessment_avg": 92.0},
                {"enrollment_id": "e2", "user_id": "u2", "status": "ACTIVE", "progress_pct": 50.0, "assessment_avg": 78.0},
                {"enrollment_id": "e3", "user_id": "u3", "status": "ACTIVE", "progress_pct": 20.0, "assessment_avg": None},
            ],
            "lessons": [
                {"lesson_id": "l1", "title": "Intro", "topic_title": "Module 1", "sort_order": 1, "started_count": 3, "completed_count": 3, "avg_watch_seconds": 300},
                {"lesson_id": "l2", "title": "Generics", "topic_title": "Module 1", "sort_order": 2, "started_count": 2, "completed_count": 1, "avg_watch_seconds": 410},
            ],
        },
        headers=auth_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_enrollments"] == 3
    assert body["completed_enrollments"] == 1
    assert body["completion_rate_pct"] == 33.33
    assert body["lesson_funnel"][1]["drop_off_pct"] == 50.0


def test_learner_progress_and_cohort_analytics(client, auth_headers):
    learner_res = client.post(
        "/internal/v1/analytics/learner-progress",
        json={
            "learner_id": "u1",
            "learner_name": "Alex Rivera",
            "courses": [
                {"course_id": "c1", "course_title": "A", "progress_pct": 100.0, "completed_lessons": 5, "total_required_lessons": 5, "assessment_avg": 88.0, "assignment_avg": 92.0, "total_study_seconds": 7200, "days_since_last_activity": 1},
                {"course_id": "c2", "course_title": "B", "progress_pct": 60.0, "completed_lessons": 3, "total_required_lessons": 5, "assessment_avg": 82.0, "assignment_avg": None, "total_study_seconds": 3600, "days_since_last_activity": 2},
            ],
            "recent_assessment_scores": [72.0, 88.0],
        },
        headers=auth_headers,
    )
    assert learner_res.status_code == 200
    l_data = learner_res.json()
    assert l_data["total_study_hours"] == 3.0
    assert l_data["score_trend_delta"] == 16.0
    assert l_data["engagement_band"] == "HIGH"

    cohort_res = client.post(
        "/internal/v1/analytics/cohort-performance",
        json={
            "cohort_id": "COHORT-2026-Q4",
            "enrollments": [
                {"enrollment_id": "e1", "user_id": "u1", "cohort_code": "COHORT-2026-Q4", "status": "COMPLETED", "progress_pct": 100.0, "assessment_avg": 95.0, "assignment_avg": 95.0},
                {"enrollment_id": "e2", "user_id": "u2", "cohort_code": "COHORT-2026-Q4", "status": "ACTIVE", "progress_pct": 70.0, "assessment_avg": 80.0, "assignment_avg": 80.0},
                {"enrollment_id": "e3", "user_id": "u3", "cohort_code": "COHORT-2026-Q4", "status": "ACTIVE", "progress_pct": 30.0, "assessment_avg": 55.0, "assignment_avg": 55.0},
            ],
        },
        headers=auth_headers,
    )
    assert cohort_res.status_code == 200
    c_data = cohort_res.json()
    assert c_data["learner_count"] == 3
    assert c_data["median_score_pct"] == 80.0
    assert c_data["score_bands"]["90-100"] == 1
    assert c_data["score_bands"]["<60"] == 1


def test_at_risk_learner_indicators(client, auth_headers):
    res = client.post(
        "/internal/v1/analytics/at-risk",
        json={
            "course_id": "course-1",
            "enrollments": [
                {"enrollment_id": "e-ok", "user_id": "u1", "status": "ACTIVE", "progress_pct": 85.0, "assessment_avg": 88.0, "days_since_last_activity": 1, "failed_attempts": 0, "missed_deadlines": 0},
                {"enrollment_id": "e-high", "user_id": "u2", "status": "ACTIVE", "progress_pct": 10.0, "assessment_avg": 45.0, "days_since_last_activity": 16, "failed_attempts": 2, "missed_deadlines": 1},
                {"enrollment_id": "e-med", "user_id": "u3", "status": "ACTIVE", "progress_pct": 20.0, "assessment_avg": 65.0, "days_since_last_activity": 8, "failed_attempts": 0, "missed_deadlines": 0},
            ],
        },
        headers=auth_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["at_risk_count"] == 2
    assert body["high_risk_count"] == 1
    assert body["medium_risk_count"] == 1
    assert body["learners"][0]["user_id"] == "u2"
    assert body["learners"][0]["risk_level"] == "HIGH"
