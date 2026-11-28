from app.schemas.grading import (
    MCQGradingRequest,
    MCQGradingResponse,
    MCQQuestionResult,
    QuestionType,
    RubricAggregationRequest,
    RubricAggregationResponse,
    RubricCriterionBreakdown,
)


def grade_mcq_attempt(payload: MCQGradingRequest) -> MCQGradingResponse:
    """Deterministically grade single-choice, true/false, and multiple-choice answers."""
    answer_map = {
        ans.question_id: list(dict.fromkeys(ans.selected_option_ids))
        for ans in payload.answers
    }

    raw_score = 0.0
    max_score = 0.0
    correct_count = 0
    item_results: list[MCQQuestionResult] = []

    for question in payload.questions:
        max_score += question.points
        selected = answer_map.get(question.question_id, [])
        selected_set = set(selected)
        correct_set = set(question.correct_option_ids)

        is_exact = selected_set == correct_set and len(correct_set) > 0
        points_earned = 0.0

        if is_exact:
            points_earned = question.points
            correct_count += 1
        elif (
            question.question_type == QuestionType.MULTIPLE_CHOICE
            and question.partial_credit
            and len(selected_set) > 0
            and len(correct_set) > 0
        ):
            # Partial credit: +1/N per correct selection, -1/N per wrong selection, clamped at [0, points]
            true_positives = len(selected_set & correct_set)
            false_positives = len(selected_set - correct_set)
            fraction = max(0.0, (true_positives - false_positives) / len(correct_set))
            points_earned = round(question.points * fraction, 4)

        raw_score += points_earned
        item_results.append(
            MCQQuestionResult(
                question_id=question.question_id,
                is_correct=is_exact,
                points_earned=round(points_earned, 2),
                max_points=round(question.points, 2),
                selected_option_ids=selected,
            )
        )

    raw_score = round(raw_score, 2)
    max_score = round(max_score, 2)
    percentage = round((raw_score / max_score) * 100.0, 2) if max_score > 0 else 0.0
    passed = percentage >= payload.passing_score_pct

    return MCQGradingResponse(
        attempt_id=payload.attempt_id,
        raw_score=raw_score,
        max_score=max_score,
        percentage=percentage,
        passed=passed,
        correct_count=correct_count,
        total_questions=len(payload.questions),
        item_results=item_results,
    )


def aggregate_rubric_scores(payload: RubricAggregationRequest) -> RubricAggregationResponse:
    """Aggregate weighted rubric scores and map them onto assignment_max_score."""
    raw_weighted_score = 0.0
    max_weighted_score = 0.0

    for item in payload.criteria:
        raw_weighted_score += item.points_awarded * item.weight
        max_weighted_score += item.max_points * item.weight

    percentage = (
        round((raw_weighted_score / max_weighted_score) * 100.0, 2)
        if max_weighted_score > 0
        else 0.0
    )
    scaled_score = round((percentage / 100.0) * payload.assignment_max_score, 2)
    passed = percentage >= payload.passing_score_pct

    breakdown: list[RubricCriterionBreakdown] = []
    for item in payload.criteria:
        contribution = (
            round(((item.points_awarded * item.weight) / max_weighted_score) * 100.0, 2)
            if max_weighted_score > 0
            else 0.0
        )
        breakdown.append(
            RubricCriterionBreakdown(
                criterion_id=item.criterion_id,
                title=item.title,
                points_awarded=round(item.points_awarded, 2),
                max_points=round(item.max_points, 2),
                weight=item.weight,
                weighted_contribution_pct=contribution,
            )
        )

    return RubricAggregationResponse(
        submission_id=payload.submission_id,
        raw_weighted_score=round(raw_weighted_score, 2),
        max_weighted_score=round(max_weighted_score, 2),
        scaled_score=scaled_score,
        assignment_max_score=round(payload.assignment_max_score, 2),
        percentage=percentage,
        passed=passed,
        breakdown=breakdown,
    )
