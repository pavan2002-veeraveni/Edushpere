import numpy as np
import pandas as pd

from app.schemas.analytics import (
    AtRiskLearnerItem,
    AtRiskRequest,
    AtRiskResponse,
    CohortPerformanceRequest,
    CohortPerformanceResponse,
    CourseCompletionRequest,
    CourseCompletionResponse,
    EnrollmentMetricInput,
    LearnerProgressRequest,
    LearnerProgressResponse,
    LessonFunnelItem,
)


def _combined_scores(enrollments: list[EnrollmentMetricInput]) -> list[float]:
    scores: list[float] = []
    for e in enrollments:
        parts = [s for s in (e.assessment_avg, e.assignment_avg) if s is not None]
        if parts:
            scores.append(sum(parts) / len(parts))
    return scores


def compute_course_completion(payload: CourseCompletionRequest) -> CourseCompletionResponse:
    total = len(payload.enrollments)
    if total == 0:
        return CourseCompletionResponse(
            course_id=payload.course_id,
            course_title=payload.course_title,
            total_enrollments=0,
            active_enrollments=0,
            completed_enrollments=0,
            completion_rate_pct=0.0,
            avg_progress_pct=0.0,
            median_progress_pct=0.0,
            avg_assessment_score_pct=None,
            lesson_funnel=[],
        )

    df = pd.DataFrame([e.model_dump() for e in payload.enrollments])
    active_count = int((df["status"] == "ACTIVE").sum())
    completed_count = int((df["status"] == "COMPLETED").sum())
    completion_rate = round((completed_count / total) * 100.0, 2)
    avg_progress = round(float(df["progress_pct"].mean()), 2)
    median_progress = round(float(np.median(df["progress_pct"].to_numpy())), 2)

    valid_assess = df["assessment_avg"].dropna()
    avg_assessment = round(float(valid_assess.mean()), 2) if not valid_assess.empty else None

    funnel: list[LessonFunnelItem] = []
    sorted_lessons = sorted(payload.lessons, key=lambda item: item.sort_order)
    for lesson in sorted_lessons:
        rate = (
            round((lesson.completed_count / total) * 100.0, 2)
            if total > 0
            else 0.0
        )
        drop_off = (
            round(max(0.0, ((lesson.started_count - lesson.completed_count) / lesson.started_count) * 100.0), 2)
            if lesson.started_count > 0
            else 0.0
        )
        funnel.append(
            LessonFunnelItem(
                lesson_id=lesson.lesson_id,
                title=lesson.title,
                topic_title=lesson.topic_title,
                sort_order=lesson.sort_order,
                started_count=lesson.started_count,
                completed_count=lesson.completed_count,
                completion_rate_pct=rate,
                drop_off_pct=drop_off,
                avg_watch_seconds=round(lesson.avg_watch_seconds, 1),
            )
        )

    return CourseCompletionResponse(
        course_id=payload.course_id,
        course_title=payload.course_title,
        total_enrollments=total,
        active_enrollments=active_count,
        completed_enrollments=completed_count,
        completion_rate_pct=completion_rate,
        avg_progress_pct=avg_progress,
        median_progress_pct=median_progress,
        avg_assessment_score_pct=avg_assessment,
        lesson_funnel=funnel,
    )


def compute_learner_progress(payload: LearnerProgressRequest) -> LearnerProgressResponse:
    enrolled = len(payload.courses)
    if enrolled == 0:
        return LearnerProgressResponse(
            learner_id=payload.learner_id,
            learner_name=payload.learner_name,
            enrolled_courses=0,
            completed_courses=0,
            overall_progress_pct=0.0,
            overall_mastery_pct=None,
            total_study_hours=0.0,
            score_trend_delta=0.0,
            engagement_band="INACTIVE",
        )

    df = pd.DataFrame([c.model_dump() for c in payload.courses])
    completed = int((df["progress_pct"] >= 100.0).sum())
    overall_progress = round(float(df["progress_pct"].mean()), 2)
    total_study_hours = round(float(df["total_study_seconds"].sum()) / 3600.0, 2)

    mastery_scores: list[float] = []
    for c in payload.courses:
        for val in (c.assessment_avg, c.assignment_avg):
            if val is not None:
                mastery_scores.append(val)
    overall_mastery = round(float(np.mean(mastery_scores)), 2) if mastery_scores else None

    trend_delta = 0.0
    if len(payload.recent_assessment_scores) >= 2:
        trend_delta = round(
            payload.recent_assessment_scores[-1] - payload.recent_assessment_scores[0],
            2,
        )

    min_inactivity = int(df["days_since_last_activity"].min())
    if min_inactivity <= 3 and overall_progress >= 50.0:
        band = "HIGH"
    elif min_inactivity <= 10:
        band = "MODERATE"
    else:
        band = "LOW"

    return LearnerProgressResponse(
        learner_id=payload.learner_id,
        learner_name=payload.learner_name,
        enrolled_courses=enrolled,
        completed_courses=completed,
        overall_progress_pct=overall_progress,
        overall_mastery_pct=overall_mastery,
        total_study_hours=total_study_hours,
        score_trend_delta=trend_delta,
        engagement_band=band,
    )


def compute_cohort_performance(payload: CohortPerformanceRequest) -> CohortPerformanceResponse:
    total = len(payload.enrollments)
    if total == 0:
        return CohortPerformanceResponse(
            cohort_id=payload.cohort_id,
            learner_count=0,
            completion_rate_pct=0.0,
            avg_progress_pct=0.0,
            mean_score_pct=None,
            median_score_pct=None,
            std_dev_score_pct=None,
            p25_score_pct=None,
            p75_score_pct=None,
            score_bands={"90-100": 0, "75-89": 0, "60-74": 0, "<60": 0},
        )

    df = pd.DataFrame([e.model_dump() for e in payload.enrollments])
    completed = int((df["status"] == "COMPLETED").sum())
    completion_rate = round((completed / total) * 100.0, 2)
    avg_progress = round(float(df["progress_pct"].mean()), 2)

    scores = _combined_scores(payload.enrollments)
    bands = {"90-100": 0, "75-89": 0, "60-74": 0, "<60": 0}
    for s in scores:
        if s >= 90:
            bands["90-100"] += 1
        elif s >= 75:
            bands["75-89"] += 1
        elif s >= 60:
            bands["60-74"] += 1
        else:
            bands["<60"] += 1

    if scores:
        arr = np.array(scores, dtype=float)
        mean_score = round(float(np.mean(arr)), 2)
        median_score = round(float(np.median(arr)), 2)
        std_dev = round(float(np.std(arr, ddof=0)), 2)
        p25 = round(float(np.percentile(arr, 25)), 2)
        p75 = round(float(np.percentile(arr, 75)), 2)
    else:
        mean_score = median_score = std_dev = p25 = p75 = None

    return CohortPerformanceResponse(
        cohort_id=payload.cohort_id,
        learner_count=total,
        completion_rate_pct=completion_rate,
        avg_progress_pct=avg_progress,
        mean_score_pct=mean_score,
        median_score_pct=median_score,
        std_dev_score_pct=std_dev,
        p25_score_pct=p25,
        p75_score_pct=p75,
        score_bands=bands,
    )


def compute_at_risk_learners(payload: AtRiskRequest) -> AtRiskResponse:
    """
    Transparent deterministic at-risk scoring rules (0-100):
    - Inactivity >= 14 days: +35 pts; >= 7 days: +20 pts
    - Low progress (< 25%) while active: +20 pts
    - Assessment average < 60%: +25 pts; < 70%: +15 pts
    - Failed attempts >= 2: +20 pts; == 1: +10 pts
    - Missed deadlines >= 1: +15 pts per missed deadline (capped at 30)
    Levels: >= 60 HIGH, 35-59 MEDIUM, < 35 LOW
    """
    items: list[AtRiskLearnerItem] = []
    high_count = 0
    medium_count = 0

    for enrollment in payload.enrollments:
        if enrollment.status == "COMPLETED":
            continue

        score = 0
        reasons: list[str] = []

        if enrollment.days_since_last_activity >= 14:
            score += 35
            reasons.append(f"Inactive for {enrollment.days_since_last_activity} days (>=14d)")
        elif enrollment.days_since_last_activity >= 7:
            score += 20
            reasons.append(f"Inactive for {enrollment.days_since_last_activity} days (>=7d)")

        if enrollment.progress_pct < 25.0 and enrollment.days_since_last_activity >= 5:
            score += 20
            reasons.append(f"Low course progress ({enrollment.progress_pct:.1f}%)")

        if enrollment.assessment_avg is not None:
            if enrollment.assessment_avg < 60.0:
                score += 25
                reasons.append(f"Low assessment average ({enrollment.assessment_avg:.1f}% < 60%)")
            elif enrollment.assessment_avg < 70.0:
                score += 15
                reasons.append(f"Borderline assessment average ({enrollment.assessment_avg:.1f}% < 70%)")

        if enrollment.failed_attempts >= 2:
            score += 20
            reasons.append(f"{enrollment.failed_attempts} failed assessment attempts")
        elif enrollment.failed_attempts == 1:
            score += 10
            reasons.append("1 failed assessment attempt")

        if enrollment.missed_deadlines > 0:
            penalty = min(30, enrollment.missed_deadlines * 15)
            score += penalty
            reasons.append(f"{enrollment.missed_deadlines} missed deadline(s)")

        risk_score = min(100, score)
        if risk_score >= 60:
            risk_level = "HIGH"
            high_count += 1
        elif risk_score >= 35:
            risk_level = "MEDIUM"
            medium_count += 1
        else:
            risk_level = "LOW"

        if risk_score >= 35:
            items.append(
                AtRiskLearnerItem(
                    enrollment_id=enrollment.enrollment_id,
                    user_id=enrollment.user_id,
                    cohort_code=enrollment.cohort_code,
                    risk_score=risk_score,
                    risk_level=risk_level,
                    reasons=reasons,
                    progress_pct=enrollment.progress_pct,
                    days_since_last_activity=enrollment.days_since_last_activity,
                )
            )

    items.sort(key=lambda item: item.risk_score, reverse=True)

    return AtRiskResponse(
        course_id=payload.course_id,
        evaluated_count=len(payload.enrollments),
        at_risk_count=len(items),
        high_risk_count=high_count,
        medium_risk_count=medium_count,
        learners=items,
    )
