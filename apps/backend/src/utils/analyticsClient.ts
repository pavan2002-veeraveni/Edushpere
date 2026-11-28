import { env } from "../config/env.js";
import { ServiceUnavailableError } from "../common/errors.js";
import { logger } from "./logger.js";

export interface McqGradingPayload {
  attempt_id: string;
  passing_score_pct: number;
  questions: Array<{
    question_id: string;
    question_type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "TRUE_FALSE";
    points: number;
    correct_option_ids: string[];
    partial_credit?: boolean;
  }>;
  answers: Array<{
    question_id: string;
    selected_option_ids: string[];
  }>;
}

export interface McqGradingResult {
  attempt_id: string;
  raw_score: number;
  max_score: number;
  percentage: number;
  passed: boolean;
  correct_count: number;
  total_questions: number;
  item_results: Array<{
    question_id: string;
    is_correct: boolean;
    points_earned: number;
    max_points: number;
    selected_option_ids: string[];
  }>;
}

export interface RubricAggregationPayload {
  submission_id: string;
  passing_score_pct: number;
  assignment_max_score: number;
  criteria: Array<{
    criterion_id: string;
    title: string;
    max_points: number;
    weight: number;
    points_awarded: number;
  }>;
}

export interface RubricAggregationResult {
  submission_id: string;
  raw_weighted_score: number;
  max_weighted_score: number;
  scaled_score: number;
  assignment_max_score: number;
  percentage: number;
  passed: boolean;
  breakdown: Array<{
    criterion_id: string;
    title: string;
    points_awarded: number;
    max_points: number;
    weight: number;
    weighted_contribution_pct: number;
  }>;
}

async function postInternal<TReq, TRes>(
  path: string,
  payload: TReq,
  correlationId?: string
): Promise<TRes> {
  const url = `${env.ANALYTICS_SERVICE_URL}${path}`;
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Service-Token": env.ANALYTICS_INTERNAL_TOKEN,
          ...(correlationId ? { "X-Correlation-Id": correlationId } : {})
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(env.ANALYTICS_TIMEOUT_MS)
      });

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new ServiceUnavailableError(
          "ANALYTICS_HTTP_ERROR",
          `Analytics service responded with status ${response.status}: ${text}`
        );
      }

      return (await response.json()) as TRes;
    } catch (err) {
      lastError = err;
      logger.warn("Analytics service call failed", {
        path,
        attempt,
        correlationId,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  if (lastError instanceof ServiceUnavailableError) {
    throw lastError;
  }
  throw new ServiceUnavailableError(
    "ANALYTICS_UNAVAILABLE",
    "Python analytics and grading service is unreachable or timed out."
  );
}

export async function checkAnalyticsHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${env.ANALYTICS_SERVICE_URL}/health`, {
      signal: AbortSignal.timeout(env.ANALYTICS_TIMEOUT_MS)
    });
    return res.ok;
  } catch {
    return false;
  }
}

export const analyticsClient = {
  gradeMcq: (payload: McqGradingPayload, correlationId?: string) =>
    postInternal<McqGradingPayload, McqGradingResult>(
      "/internal/v1/grading/mcq",
      payload,
      correlationId
    ),

  aggregateRubric: (payload: RubricAggregationPayload, correlationId?: string) =>
    postInternal<RubricAggregationPayload, RubricAggregationResult>(
      "/internal/v1/grading/rubric",
      payload,
      correlationId
    ),

  validateCsv: (
    payload: { import_type: "QUESTIONS" | "ENROLLMENTS" | "LESSONS"; csv_content: string },
    correlationId?: string
  ) =>
    postInternal<
      typeof payload,
      {
        import_type: string;
        valid: boolean;
        total_rows: number;
        valid_rows: number;
        invalid_rows: number;
        issues: Array<{ row_number: number; field: string; message: string }>;
        normalized_records: Array<Record<string, unknown>>;
      }
    >("/internal/v1/imports/csv/validate", payload, correlationId),

  validateAssignmentMetadata: (
    payload: {
      file_name: string;
      mime_type: string;
      size_bytes: number;
      max_file_size_bytes: number;
      allowed_mime_types: string[];
      sha256_checksum: string;
    },
    correlationId?: string
  ) =>
    postInternal<
      typeof payload,
      {
        valid: boolean;
        sanitized_file_name: string;
        extension: string;
        mime_type: string;
        size_bytes: number;
        checksum_verified_format: boolean;
        warnings: string[];
        errors: string[];
      }
    >("/internal/v1/assignments/metadata", payload, correlationId),

  prepareCertificate: (
    payload: {
      user_id: string;
      learner_name: string;
      learner_email: string;
      course_id: string;
      course_title: string;
      enrollment_id: string;
      completed_required_lessons: number;
      total_required_lessons: number;
      assessment_scores_pct: number[];
      assignment_scores_pct: number[];
      passing_score_pct: number;
      issued_year: number;
    },
    correlationId?: string
  ) =>
    postInternal<
      typeof payload,
      {
        eligible: boolean;
        reasons: string[];
        final_score_pct: number;
        honors_tier: string;
        verification_code: string;
        payload: Record<string, unknown>;
      }
    >("/internal/v1/certificates/prepare", payload, correlationId),

  courseCompletionAnalytics: (payload: Record<string, unknown>, correlationId?: string) =>
    postInternal<Record<string, unknown>, Record<string, unknown>>(
      "/internal/v1/analytics/course-completion",
      payload,
      correlationId
    ),

  learnerProgressAnalytics: (payload: Record<string, unknown>, correlationId?: string) =>
    postInternal<Record<string, unknown>, Record<string, unknown>>(
      "/internal/v1/analytics/learner-progress",
      payload,
      correlationId
    ),

  cohortPerformanceAnalytics: (payload: Record<string, unknown>, correlationId?: string) =>
    postInternal<Record<string, unknown>, Record<string, unknown>>(
      "/internal/v1/analytics/cohort-performance",
      payload,
      correlationId
    ),

  atRiskAnalytics: (payload: Record<string, unknown>, correlationId?: string) =>
    postInternal<Record<string, unknown>, Record<string, unknown>>(
      "/internal/v1/analytics/at-risk",
      payload,
      correlationId
    )
};
