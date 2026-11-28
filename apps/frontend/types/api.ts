export type RoleName = "LEARNER" | "INSTRUCTOR" | "COURSE_AUTHOR" | "ASSESSOR" | "ADMIN";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roles: RoleName[];
  permissions?: string[];
  timezone?: string;
  bio?: string | null;
  notificationPreferences?: {
    emailEnabled: boolean;
    inAppEnabled: boolean;
    calendarEnabled: boolean;
  } | null;
}

export interface ApiEnvelope<T> {
  success: boolean;
  requestId: string | null;
  data: T;
  meta?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CourseSummary {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  description: string;
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  priceCents: number;
  currency: string;
  status: "DRAFT" | "IN_REVIEW" | "PUBLISHED" | "ARCHIVED";
  requireSequential: boolean;
  passingScorePct: number;
  estimatedHours: number;
  category?: { id: string; slug: string; name: string } | null;
  instructors?: Array<{ user: { id: string; fullName: string } }>;
  _count?: { topics: number; enrollments: number };
}

export interface EnrollmentRecord {
  id: string;
  userId: string;
  courseId: string;
  cohortCode?: string | null;
  status: "PENDING_PAYMENT" | "ACTIVE" | "COMPLETED" | "DROPPED" | "SUSPENDED";
  enrolledAt: string;
  completedAt?: string | null;
  course: CourseSummary;
  courseProgress?: {
    completedLessons: number;
    totalRequiredLessons: number;
    progressPct: number;
    assessmentScoreAvg?: number | null;
    assignmentScoreAvg?: number | null;
    isEligibleForCertificate: boolean;
  } | null;
  certificate?: {
    id: string;
    verificationCode: string;
    issuedAt: string;
    honorsTier: string;
  } | null;
}

export interface SubmissionQueueItem {
  id: string;
  status: "SUBMITTED" | "UNDER_REVIEW" | "GRADED" | "RETURNED";
  submittedAt: string;
  attemptNumber: number;
  isLate: boolean;
  submissionText?: string | null;
  learner: { id: string; fullName: string; email: string };
  assignment: {
    id: string;
    title: string;
    maxScore: number;
    course: { id: string; title: string };
  };
  files: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number; downloadUrl?: string }>;
  grades: Array<{ id: string; score: number; maxScore: number; percentage: number; passed: boolean }>;
}
