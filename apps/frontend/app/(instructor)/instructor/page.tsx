"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, CheckSquare, PlusCircle, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";

interface CourseDetailShape {
  topics?: Array<{ id: string; title: string; lessons: Array<{ id: string; title: string }> }>;
  assessments?: Array<{ id: string; title: string }>;
}

export default function InstructorPortalPage() {
  const queryClient = useQueryClient();
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const [topicTitle, setTopicTitle] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [lessonTitle, setLessonTitle] = useState("");
  const [assessTitle, setAssessTitle] = useState("");
  const [reviewNotes, setReviewNotes] = useState("Curriculum and assessments verified.");
  const [selectedCohort, setSelectedCohort] = useState("COHORT-2026-Q4");
  const [notice, setNotice] = useState<string | null>(null);

  const coursesQ = useQuery({
    queryKey: ["instructor-courses"],
    queryFn: () => lmsService.listCourses({ mine: true })
  });

  const courses = coursesQ.data?.data ?? [];
  const activeCourseId = selectedCourseId || courses[0]?.id || "";

  const courseDetailQ = useQuery({
    queryKey: ["instructor-course-detail", activeCourseId],
    queryFn: () => lmsService.getCourse(activeCourseId),
    enabled: Boolean(activeCourseId)
  });
  const detail = (courseDetailQ.data?.data ?? {}) as CourseDetailShape;
  const topics = detail.topics ?? [];
  const activeTopicId = selectedTopicId && topics.some((t) => t.id === selectedTopicId) ? selectedTopicId : topics[0]?.id || "";

  const courseAnalyticsQ = useQuery({
    queryKey: ["course-analytics", activeCourseId],
    queryFn: () => lmsService.courseAnalytics(activeCourseId),
    enabled: Boolean(activeCourseId)
  });

  const enrollmentsQ = useQuery({
    queryKey: ["course-enrollments", activeCourseId],
    queryFn: () => lmsService.getCourseEnrollments(activeCourseId),
    enabled: Boolean(activeCourseId)
  });

  const atRiskQ = useQuery({
    queryKey: ["at-risk", activeCourseId],
    queryFn: () => lmsService.atRiskAnalytics(activeCourseId || undefined)
  });

  const roster = useMemo(() => enrollmentsQ.data?.data ?? [], [enrollmentsQ.data]);
  const cohorts = useMemo(() => {
    const codes = new Set<string>(["COHORT-2026-Q4"]);
    for (const enr of roster) {
      if (typeof enr.cohortCode === "string" && enr.cohortCode) codes.add(enr.cohortCode);
    }
    return Array.from(codes);
  }, [roster]);

  const cohortQ = useQuery({
    queryKey: ["instructor-cohort", selectedCohort],
    queryFn: () => lmsService.cohortAnalytics(selectedCohort),
    enabled: Boolean(selectedCohort)
  });

  const addTopicMut = useMutation({
    mutationFn: () => lmsService.createTopic(activeCourseId, { title: topicTitle }),
    onSuccess: () => {
      setTopicTitle("");
      setNotice("Topic added to course syllabus.");
      void queryClient.invalidateQueries({ queryKey: ["instructor-course-detail", activeCourseId] });
    },
    onError: (err) => setNotice(err instanceof ApiError ? err.message : "Failed to add topic")
  });

  const addLessonMut = useMutation({
    mutationFn: () =>
      lmsService.createLesson(activeTopicId, {
        title: lessonTitle,
        lessonType: "TEXT",
        contentMarkdown: `# ${lessonTitle}\n\nInstructor-authored lesson module.`,
        isRequired: true,
        isPublished: true
      }),
    onSuccess: () => {
      setLessonTitle("");
      setNotice("Lesson added to selected topic.");
      void queryClient.invalidateQueries({ queryKey: ["instructor-course-detail", activeCourseId] });
    },
    onError: (err) => setNotice(err instanceof ApiError ? err.message : "Failed to add lesson")
  });

  const addAssessmentMut = useMutation({
    mutationFn: () =>
      lmsService.createAssessment(activeCourseId, {
        title: assessTitle,
        policy: { maxAttempts: 3, passingScorePct: 70 }
      }),
    onSuccess: () => {
      setAssessTitle("");
      setNotice("Assessment created for selected course.");
      void queryClient.invalidateQueries({ queryKey: ["instructor-course-detail", activeCourseId] });
    },
    onError: (err) => setNotice(err instanceof ApiError ? err.message : "Failed to create assessment")
  });

  const reviewMut = useMutation({
    mutationFn: (decision: "APPROVED" | "CHANGES_REQUESTED") =>
      lmsService.reviewCourse(activeCourseId, { decision, notes: reviewNotes }),
    onSuccess: (_res, decision) => {
      setNotice(`Editorial review recorded (${decision}).`);
      void queryClient.invalidateQueries({ queryKey: ["instructor-courses"] });
    },
    onError: (err) => setNotice(err instanceof ApiError ? err.message : "Failed to submit review")
  });

  const analytics = courseAnalyticsQ.data?.data as
    | {
        completion_rate_pct: number;
        avg_progress_pct: number;
        total_enrollments: number;
        lesson_funnel: Array<{ title: string; completion_rate_pct: number; drop_off_pct: number }>;
      }
    | undefined;

  const atRisk = atRiskQ.data?.data as
    | {
        at_risk_count: number;
        learners: Array<{
          enrollment_id: string;
          learnerName?: string;
          risk_score: number;
          risk_level: string;
          reasons: string[];
        }>;
      }
    | undefined;

  const cohort = cohortQ.data?.data as
    | {
        learner_count?: number;
        mean_score_pct?: number;
        median_score_pct?: number;
        completion_rate_pct?: number;
      }
    | undefined;

  return (
    <PortalShell
      title="Instructor Hub"
      subtitle="Manage courses, inspect cohort progress, review curriculum drafts, and monitor at-risk learners."
      allowedRoles={["INSTRUCTOR", "ADMIN"]}
    >
      {notice ? (
        <div className="mb-4 rounded-lg border border-primary/20 bg-primary/5 px-4 py-2.5 text-sm text-primary">
          {notice}
        </div>
      ) : null}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Label htmlFor="course-select">Active Course:</Label>
          <select
            id="course-select"
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            value={activeCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.status})
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <Link href="/author">
            <Button variant="outline" size="sm">Open Course Authoring Studio</Button>
          </Link>
          <Link href="/assessor">
            <Button variant="outline" size="sm">Open Assessor Queue</Button>
          </Link>
        </div>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Enrollments</CardDescription>
            <CardTitle className="text-2xl">{analytics?.total_enrollments ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Completion Rate</CardDescription>
            <CardTitle className="text-2xl">{analytics?.completion_rate_pct ?? 0}%</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Avg Course Progress</CardDescription>
            <CardTitle className="text-2xl">{analytics?.avg_progress_pct ?? 0}%</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>At-Risk Learners</CardDescription>
            <CardTitle className="text-2xl text-amber-600">{atRisk?.at_risk_count ?? 0}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-primary" /> Lesson Completion Funnel (FastAPI)
            </CardTitle>
            <CardDescription>Completion percentage and drop-off per lesson</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {analytics?.lesson_funnel?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.lesson_funnel}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="title" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} />
                  <Tooltip />
                  <Bar dataKey="completion_rate_pct" name="Completion %" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">No lesson telemetry yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> At-Risk Learner Indicators
            </CardTitle>
            <CardDescription>Deterministic FastAPI risk scoring (inactivity, failed attempts, pace)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!atRisk?.learners?.length ? (
              <p className="text-sm text-muted-foreground">No at-risk learners flagged for this course.</p>
            ) : (
              atRisk.learners.map((item) => (
                <div key={item.enrollment_id} className="rounded-lg border border-border p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{item.learnerName ?? item.enrollment_id}</span>
                    <Badge variant={item.risk_level === "HIGH" ? "destructive" : "warning"}>
                      {item.risk_level} ({item.risk_score})
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">{item.reasons.join(" • ")}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <PlusCircle className="h-4 w-4 text-primary" /> Quick Curriculum Builder
            </CardTitle>
            <CardDescription>{topics.length} topics • {(detail.assessments ?? []).length} quizzes</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <Input
                placeholder="New topic title..."
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
              />
              <Button
                disabled={!activeCourseId || !topicTitle.trim() || addTopicMut.isPending}
                onClick={() => addTopicMut.mutate()}
              >
                Add Topic
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                aria-label="Select topic for new lesson"
                className="h-9 rounded-md border border-input bg-card px-2 text-sm"
                value={activeTopicId}
                onChange={(e) => setSelectedTopicId(e.target.value)}
              >
                {topics.length === 0 ? <option value="">No topics</option> : null}
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <Input
                placeholder="New lesson title..."
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={!activeTopicId || !lessonTitle.trim() || addLessonMut.isPending}
                onClick={() => addLessonMut.mutate()}
              >
                Add Lesson
              </Button>
            </div>
            <div className="flex gap-2">
              <Input
                placeholder="New assessment title..."
                value={assessTitle}
                onChange={(e) => setAssessTitle(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={!activeCourseId || !assessTitle.trim() || addAssessmentMut.isPending}
                onClick={() => addAssessmentMut.mutate()}
              >
                Add Quiz
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckSquare className="h-4 w-4 text-primary" /> Editorial Review & Cohort Benchmark
            </CardTitle>
            <CardDescription>Approve course drafts or compare cohort metrics.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Input
                placeholder="Editorial review notes..."
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={!activeCourseId || reviewMut.isPending}
                  onClick={() => reviewMut.mutate("APPROVED")}
                >
                  Approve Draft
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!activeCourseId || reviewMut.isPending}
                  onClick={() => reviewMut.mutate("CHANGES_REQUESTED")}
                >
                  Request Changes
                </Button>
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="cohort-select" className="text-xs font-semibold">Cohort Performance:</Label>
                <select
                  id="cohort-select"
                  className="h-8 rounded border border-input bg-card px-2 text-xs"
                  value={selectedCohort}
                  onChange={(e) => setSelectedCohort(e.target.value)}
                >
                  {cohorts.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded border border-border p-2.5">
                <div>
                  <p className="text-muted-foreground">Learners</p>
                  <p className="font-semibold text-sm">{cohort?.learner_count ?? 0}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Mean Score</p>
                  <p className="font-semibold text-sm">{cohort?.mean_score_pct ?? "—"}%</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Completion</p>
                  <p className="font-semibold text-sm">{cohort?.completion_rate_pct ?? 0}%</p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-primary" /> Enrolled Learner Roster
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {roster.length === 0 ? (
              <p className="text-muted-foreground">No learners enrolled in this course yet.</p>
            ) : (
              roster.map((enr) => {
                const learner = enr.user as { fullName: string; email: string };
                const prog = enr.courseProgress as { progressPct?: number } | undefined;
                return (
                  <div key={String(enr.id)} className="flex items-center justify-between rounded border border-border p-2.5">
                    <div>
                      <p className="font-medium">{learner.fullName}</p>
                      <p className="text-muted-foreground">{learner.email}</p>
                    </div>
                    <Badge variant="secondary">{Math.round(prog?.progressPct ?? 0)}%</Badge>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}
