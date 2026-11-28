import { apiClient, apiRequest } from "@/lib/api-client";
import { CourseSummary, EnrollmentRecord, SubmissionQueueItem } from "@/types/api";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

export const lmsService = {
  listCourses: (params?: { search?: string; level?: string; category?: string; mine?: boolean; page?: number }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.level) qs.set("level", params.level);
    if (params?.category) qs.set("category", params.category);
    if (params?.mine) qs.set("mine", "true");
    if (params?.page) qs.set("page", String(params.page));
    const query = qs.toString();
    return apiClient.get<CourseSummary[]>(`/courses${query ? `?${query}` : ""}`);
  },
  getCategories: () => apiClient.get<Array<{ id: string; slug: string; name: string }>>("/courses/categories"),
  getCourse: (id: string) => apiClient.get<Record<string, unknown>>(`/courses/${id}`),
  createCourse: (body: Record<string, unknown>) => apiClient.post<CourseSummary>("/courses", body),
  updateCourse: (id: string, body: Record<string, unknown>) => apiClient.patch<CourseSummary>(`/courses/${id}`, body),
  createCourseVersion: (id: string, changelog: string) =>
    apiClient.post<Record<string, unknown>>(`/courses/${id}/versions`, { changelog }),
  reviewCourse: (
    id: string,
    body: { courseVersionId?: string; decision: "APPROVED" | "CHANGES_REQUESTED"; notes?: string }
  ) => apiClient.post<Record<string, unknown>>(`/courses/${id}/review`, body),
  getCourseHistory: (id: string) =>
    apiClient.get<{
      versions: Array<{ id: string; versionNumber: number; status: string; changelog: string; createdAt: string }>;
      changes: Array<{ id: string; changeType: string; summary: string; createdAt: string }>;
      reviews: Array<{ id: string; decision: string; notes?: string | null; createdAt: string; reviewer?: { fullName: string } }>;
    }>(`/courses/${id}/history`),
  publishCourse: (id: string, changelog?: string) => apiClient.post(`/courses/${id}/publish`, { changelog }),
  createTopic: (courseId: string, body: { title: string; description?: string }) =>
    apiClient.post<Record<string, unknown>>(`/courses/${courseId}/topics`, body),
  createLesson: (topicId: string, body: Record<string, unknown>) =>
    apiClient.post<Record<string, unknown>>(`/topics/${topicId}/lessons`, body),
  getLesson: (lessonId: string) => apiClient.get<Record<string, unknown>>(`/lessons/${lessonId}`),
  recordLessonProgress: (lessonId: string, body: { watchSeconds?: number; lastPositionSeconds?: number; completed?: boolean }) =>
    apiClient.post(`/lessons/${lessonId}/progress`, body),
  enrollCourse: (courseId: string, body?: { cohortCode?: string; paymentRef?: string }) =>
    apiClient.post(`/courses/${courseId}/enroll`, body ?? {}),
  myEnrollments: () => apiClient.get<EnrollmentRecord[]>("/enrollments/me"),
  getCourseEnrollments: (courseId: string) =>
    apiClient.get<Array<Record<string, unknown>>>(`/courses/${courseId}/enrollments`),
  getCourseProgress: (courseId: string) => apiClient.get<Record<string, unknown>>(`/courses/${courseId}/progress`),
  createAssessment: (courseId: string, body: Record<string, unknown>) =>
    apiClient.post<Record<string, unknown>>(`/courses/${courseId}/assessments`, body),
  addAssessmentQuestions: (assessmentId: string, questions: Array<Record<string, unknown>>) =>
    apiClient.post<Record<string, unknown>>(`/assessments/${assessmentId}/questions`, { questions }),
  getAssessment: (id: string) => apiClient.get<Record<string, unknown>>(`/assessments/${id}`),
  startAttempt: (assessmentId: string) => apiClient.post<Record<string, unknown>>(`/assessments/${assessmentId}/attempts`),
  submitAttempt: (attemptId: string, body: { answers: Array<{ questionId: string; selectedOptionIds: string[] }>; clientSubmissionId?: string }) =>
    apiClient.post<Record<string, unknown>>(`/attempts/${attemptId}/submit`, body),
  createAssignment: (courseId: string, body: Record<string, unknown>) =>
    apiClient.post<Record<string, unknown>>(`/courses/${courseId}/assignments`, body),
  getAssignment: (id: string) => apiClient.get<Record<string, unknown>>(`/assignments/${id}`),
  submitAssignment: (assignmentId: string, formData: FormData) =>
    apiClient.post<Record<string, unknown>>(`/assignments/${assignmentId}/submissions`, formData),
  listSubmissions: (status?: string) =>
    apiClient.get<SubmissionQueueItem[]>(`/submissions${status ? `?status=${status}` : ""}`),
  getSubmission: (id: string) => apiClient.get<Record<string, unknown>>(`/submissions/${id}`),
  gradeSubmission: (id: string, body: Record<string, unknown>) =>
    apiClient.post<Record<string, unknown>>(`/submissions/${id}/grade`, body),
  myGrades: () => apiClient.get<Array<Record<string, unknown>>>("/grades/me"),
  myCertificates: () => apiClient.get<Array<Record<string, unknown>>>("/certificates/me"),
  issueCertificate: (courseId: string) => apiClient.post<Record<string, unknown>>(`/courses/${courseId}/certificates/issue`, {}),
  verifyCertificate: (code: string) => apiClient.get<Record<string, unknown>>(`/certificates/verify/${encodeURIComponent(code)}`),
  myNotifications: () => apiClient.get<{ notifications: Array<Record<string, unknown>>; unreadCount: number }>("/notifications/me"),
  markNotificationRead: (id: string) => apiClient.patch(`/notifications/${id}/read`, {}),
  markAllNotificationsRead: () => apiClient.patch<{ updated: boolean }>("/notifications/read-all", {}),
  updateProfile: (body: {
    fullName?: string;
    timezone?: string;
    bio?: string;
    emailEnabled?: boolean;
    inAppEnabled?: boolean;
    calendarEnabled?: boolean;
  }) => apiClient.patch<Record<string, unknown>>("/users/me", body),
  importCourseCsv: (courseId: string, importType: "QUESTIONS" | "ENROLLMENTS" | "LESSONS", csvContent: string) =>
    apiClient.post<{ validRows: number; jobId: string }>(`/imports/courses/${courseId}/csv`, {
      importType,
      csvContent
    }),
  createCheckout: (courseId: string) => apiClient.post<Record<string, unknown>>("/integrations/payments/checkout", { courseId }),
  simulateWebhook: (payload: unknown, signatureHeader: string) =>
    apiRequest<Record<string, unknown>>("/integrations/payments/webhook", {
      method: "POST",
      headers: { "X-EduSphere-Signature": signatureHeader },
      body: JSON.stringify(payload)
    }),
  getIntegrationStatus: () => apiClient.get<Array<Record<string, unknown>>>("/integrations/status"),
  listSandboxMail: () => apiClient.get<{ directory: string; files: string[] }>("/integrations/sandbox-mail"),
  platformSummary: () => apiClient.get<Record<string, number>>("/analytics/platform/summary"),
  courseAnalytics: (courseId: string) => apiClient.get<Record<string, unknown>>(`/analytics/courses/${courseId}`),
  atRiskAnalytics: (courseId?: string) => apiClient.get<Record<string, unknown>>(`/analytics/at-risk${courseId ? `?courseId=${courseId}` : ""}`),
  cohortAnalytics: (cohortId: string) => apiClient.get<Record<string, unknown>>(`/analytics/cohorts/${cohortId}`),
  listUsers: (search?: string) => apiClient.get<Array<Record<string, unknown>>>(`/users${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  updateUserRoles: (userId: string, roles: string[]) => apiClient.put(`/users/${userId}/roles`, { roles }),
  updateUserStatus: (userId: string, status: string) => apiClient.patch(`/users/${userId}`, { status }),
  auditLogs: () => apiClient.get<Array<Record<string, unknown>>>("/admin/audit-logs"),
  backgroundJobs: () => apiClient.get<{ jobs: Array<Record<string, unknown>>; outbox: Array<Record<string, unknown>> }>("/admin/jobs"),
  retryJob: (jobId: string) => apiClient.post(`/admin/jobs/${encodeURIComponent(jobId)}/retry`, {}),
  getSystemReadiness: async (): Promise<{
    success: boolean;
    checks: { database: string; redis: string; analytics: string };
  }> => {
    const res = await fetch(`${API_BASE_URL}/ready`, { credentials: "include" });
    return (await res.json()) as {
      success: boolean;
      checks: { database: string; redis: string; analytics: string };
    };
  }
};
