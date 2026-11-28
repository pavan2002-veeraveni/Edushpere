"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckCircle2, CreditCard, FileText, HelpCircle, Lock, PlayCircle } from "lucide-react";
import { Badge, ProgressBar } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { formatCurrency, formatDuration } from "@/lib/utils";
import { lmsService } from "@/services/lms.service";

interface LessonItem {
  id: string;
  title: string;
  lessonType: string;
  durationSeconds: number;
  isPreview: boolean;
  isRequired: boolean;
}

interface TopicItem {
  id: string;
  title: string;
  lessons: LessonItem[];
}

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const courseQ = useQuery({
    queryKey: ["course-detail", params.id],
    queryFn: () => lmsService.getCourse(params.id)
  });

  const progressQ = useQuery({
    queryKey: ["course-progress", params.id],
    queryFn: () => lmsService.getCourseProgress(params.id),
    enabled: Boolean((courseQ.data?.data as { viewerEnrollment?: unknown } | undefined)?.viewerEnrollment)
  });

  const enrollMut = useMutation({
    mutationFn: () => lmsService.enrollCourse(params.id),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedbackMsg("Enrolled successfully! Your sequential syllabus is now active.");
      void queryClient.invalidateQueries({ queryKey: ["course-detail", params.id] });
      void queryClient.invalidateQueries({ queryKey: ["course-progress", params.id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Enrollment failed.");
    }
  });

  const checkoutMut = useMutation({
    mutationFn: async () => {
      const checkout = await lmsService.createCheckout(params.id);
      const sim = (checkout.data as {
        sandboxWebhookSimulation: { payload: unknown; signatureHeader: string };
      }).sandboxWebhookSimulation;
      return lmsService.simulateWebhook(sim.payload, sim.signatureHeader);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setFeedbackMsg("Sandbox payment webhook verified and enrollment activated!");
      void queryClient.invalidateQueries({ queryKey: ["course-detail", params.id] });
      void queryClient.invalidateQueries({ queryKey: ["course-progress", params.id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Sandbox checkout failed.");
    }
  });

  const certMut = useMutation({
    mutationFn: () => lmsService.issueCertificate(params.id),
    onSuccess: (res) => {
      setErrorMsg(null);
      setFeedbackMsg(
        `Certificate issued! Verification code: ${String((res.data as { verificationCode?: string }).verificationCode)}`
      );
      void queryClient.invalidateQueries({ queryKey: ["my-certificates"] });
      void queryClient.invalidateQueries({ queryKey: ["course-detail", params.id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Not eligible for certificate yet.");
    }
  });

  const course = courseQ.data?.data as
    | {
        id: string;
        title: string;
        subtitle?: string;
        description: string;
        level: string;
        priceCents: number;
        currency: string;
        passingScorePct: number;
        requireSequential: boolean;
        prerequisites?: Array<{ prerequisiteCourse: { id: string; title: string } }>;
        topics?: TopicItem[];
        assessments?: Array<{ id: string; title: string; isRequired: boolean }>;
        assignments?: Array<{ id: string; title: string; maxScore: number }>;
        viewerEnrollment?: { id: string; status: string } | null;
        isStaff?: boolean;
      }
    | undefined;

  const progressData = progressQ.data?.data as
    | {
        courseProgress?: { progressPct: number; isEligibleForCertificate: boolean };
        lessonStates?: Array<{ lessonId: string; unlocked: boolean; completed: boolean }>;
      }
    | undefined;

  const stateMap = new Map(
    (progressData?.lessonStates ?? []).map((s) => [s.lessonId, s])
  );

  return (
    <PortalShell
      title={course?.title ?? "Course Overview"}
      subtitle={course?.subtitle ?? "Curriculum, assessments, assignments, and certification requirements"}
    >
      {feedbackMsg ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {feedbackMsg}
        </div>
      ) : null}
      {errorMsg ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {courseQ.isLoading || !course ? (
        <div className="h-56 animate-pulse rounded-xl border border-border bg-card" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <Badge variant="secondary">{course.level}</Badge>
                    <Badge>{formatCurrency(course.priceCents, course.currency)}</Badge>
                    {course.requireSequential ? <Badge variant="warning">Sequential Unlock</Badge> : null}
                  </div>
                  <span className="text-xs text-muted-foreground">Passing score: {course.passingScorePct}%</span>
                </div>
                <CardDescription className="pt-2 text-sm text-foreground">
                  {course.description}
                </CardDescription>
              </CardHeader>
              {course.prerequisites && course.prerequisites.length > 0 ? (
                <CardContent className="border-t border-border pt-3 text-xs text-muted-foreground">
                  <strong>Prerequisites:</strong>{" "}
                  {course.prerequisites.map((p) => p.prerequisiteCourse.title).join(", ")}
                </CardContent>
              ) : null}
            </Card>

            <div className="space-y-4">
              <h2 className="text-lg font-semibold">Course Syllabus</h2>
              {(course.topics ?? []).map((topic) => (
                <Card key={topic.id}>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">{topic.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {topic.lessons.map((lesson) => {
                      const state = stateMap.get(lesson.id);
                      const unlocked =
                        course.isStaff || lesson.isPreview || (state ? state.unlocked : false);
                      const completed = state?.completed ?? false;
                      return (
                        <div
                          key={lesson.id}
                          className="flex items-center justify-between rounded-lg border border-border px-3.5 py-2.5 text-sm"
                        >
                          <div className="flex items-center gap-2.5">
                            {completed ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            ) : unlocked ? (
                              <PlayCircle className="h-4 w-4 text-primary" />
                            ) : (
                              <Lock className="h-4 w-4 text-muted-foreground" />
                            )}
                            <div>
                              <p className="font-medium">{lesson.title}</p>
                              <p className="text-xs text-muted-foreground">
                                {lesson.lessonType} • {formatDuration(lesson.durationSeconds)}
                              </p>
                            </div>
                          </div>
                          {unlocked ? (
                            <Link href={`/lessons/${lesson.id}`}>
                              <Button size="sm" variant={completed ? "outline" : "default"}>
                                {completed ? "Review" : "Open"}
                              </Button>
                            </Link>
                          ) : (
                            <Badge variant="secondary">Locked</Badge>
                          )}
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Enrollment & Progress</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {course.viewerEnrollment ? (
                  <>
                    <div className="space-y-2">
                      <div className="flex justify-between text-xs">
                        <span>Course Progress</span>
                        <span className="font-semibold">
                          {Math.round(progressData?.courseProgress?.progressPct ?? 0)}%
                        </span>
                      </div>
                      <ProgressBar value={progressData?.courseProgress?.progressPct ?? 0} />
                    </div>
                    <Button
                      className="w-full"
                      variant="outline"
                      onClick={() => certMut.mutate()}
                      disabled={certMut.isPending}
                    >
                      <Award className="h-4 w-4" />
                      {certMut.isPending ? "Evaluating Eligibility..." : "Issue Certificate"}
                    </Button>
                  </>
                ) : course.priceCents > 0 ? (
                  <Button
                    className="w-full"
                    onClick={() => checkoutMut.mutate()}
                    disabled={checkoutMut.isPending}
                  >
                    <CreditCard className="h-4 w-4" />
                    {checkoutMut.isPending
                      ? "Settling Sandbox Payment..."
                      : `Pay ${formatCurrency(course.priceCents, course.currency)} (Sandbox)`}
                  </Button>
                ) : (
                  <Button
                    className="w-full"
                    onClick={() => enrollMut.mutate()}
                    disabled={enrollMut.isPending}
                  >
                    {enrollMut.isPending ? "Enrolling..." : "Enroll Now"}
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Assessments & Assignments</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {(course.assessments ?? []).map((a) => (
                  <Link
                    key={a.id}
                    href={`/assessments/${a.id}`}
                    className="flex items-center justify-between rounded-lg border border-border p-3 text-sm hover:bg-muted/50"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <HelpCircle className="h-4 w-4 text-primary" /> {a.title}
                    </span>
                    <Badge variant="secondary">Quiz</Badge>
                  </Link>
                ))}
                {(course.assignments ?? []).map((asgn) => (
                  <Link
                    key={asgn.id}
                    href={`/assignments/${asgn.id}`}
                    className="flex items-center justify-between rounded-lg border border-border p-3 text-sm hover:bg-muted/50"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <FileText className="h-4 w-4 text-amber-600" /> {asgn.title}
                    </span>
                    <Badge variant="secondary">{asgn.maxScore} pts</Badge>
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
