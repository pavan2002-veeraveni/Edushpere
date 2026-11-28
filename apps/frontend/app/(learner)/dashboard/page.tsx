"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Award, Bell, BookOpen, CheckCircle2, Clock, Compass } from "lucide-react";
import { Badge, ProgressBar } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalShell } from "@/components/ui/portal-shell";
import { lmsService } from "@/services/lms.service";

export default function LearnerDashboardPage() {
  const enrollmentsQ = useQuery({ queryKey: ["my-enrollments"], queryFn: lmsService.myEnrollments });
  const gradesQ = useQuery({ queryKey: ["my-grades"], queryFn: lmsService.myGrades });
  const certsQ = useQuery({ queryKey: ["my-certificates"], queryFn: lmsService.myCertificates });
  const notifQ = useQuery({ queryKey: ["my-notifications"], queryFn: lmsService.myNotifications });

  const enrollments = enrollmentsQ.data?.data ?? [];
  const grades = gradesQ.data?.data ?? [];
  const certs = certsQ.data?.data ?? [];
  const notifications = notifQ.data?.data?.notifications ?? [];

  const avgProgress =
    enrollments.length > 0
      ? Math.round(
          enrollments.reduce((acc, e) => acc + (e.courseProgress?.progressPct ?? 0), 0) /
            enrollments.length
        )
      : 0;

  return (
    <PortalShell
      title="Learner Dashboard"
      subtitle="Track active enrollments, progress, grades, and earned credentials."
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Enrolled Courses</CardDescription>
            <CardTitle className="text-2xl">{enrollments.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5 text-primary" /> Active & completed programs
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Average Completion</CardDescription>
            <CardTitle className="text-2xl">{avgProgress}%</CardTitle>
          </CardHeader>
          <CardContent>
            <ProgressBar value={avgProgress} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Recorded Grades</CardDescription>
            <CardTitle className="text-2xl">{grades.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Assessments & rubrics
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Certificates Earned</CardDescription>
            <CardTitle className="text-2xl">{certs.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Award className="h-3.5 w-3.5 text-amber-600" /> Server-verified credentials
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">My Courses</h2>
            <Link href="/catalog">
              <Button size="sm" variant="outline">
                <Compass className="h-4 w-4" /> Browse Catalog
              </Button>
            </Link>
          </div>

          {enrollmentsQ.isLoading ? (
            <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />
          ) : enrollments.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center space-y-3">
                <p className="text-sm text-muted-foreground">You are not enrolled in any courses yet.</p>
                <Link href="/catalog">
                  <Button>Explore Course Catalog</Button>
                </Link>
              </CardContent>
            </Card>
          ) : (
            enrollments.map((enr) => {
              const pct = enr.courseProgress?.progressPct ?? 0;
              return (
                <Card key={enr.id}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle>{enr.course.title}</CardTitle>
                        <CardDescription>{enr.course.subtitle}</CardDescription>
                      </div>
                      <Badge variant={enr.status === "COMPLETED" ? "success" : "default"}>
                        {enr.status}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {enr.courseProgress?.completedLessons ?? 0} /{" "}
                        {enr.courseProgress?.totalRequiredLessons ?? 0} lessons completed
                      </span>
                      <span className="font-medium text-foreground">{Math.round(pct)}%</span>
                    </div>
                    <ProgressBar value={pct} />
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> Cohort: {enr.cohortCode ?? "General"}
                      </span>
                      <Link href={`/courses/${enr.courseId}`}>
                        <Button size="sm">Continue Learning</Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="h-4 w-4 text-primary" /> Notifications
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {notifications.length === 0 ? (
                <p className="text-xs text-muted-foreground">No notifications yet.</p>
              ) : (
                notifications.slice(0, 5).map((n) => (
                  <div key={String(n.id)} className="rounded-lg border border-border p-3 text-xs">
                    <p className="font-medium text-foreground">{String(n.title)}</p>
                    <p className="mt-1 text-muted-foreground">{String(n.body)}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Grades</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {grades.length === 0 ? (
                <p className="text-xs text-muted-foreground">No graded items yet.</p>
              ) : (
                grades.slice(0, 5).map((g) => (
                  <div key={String(g.id)} className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                    <div>
                      <p className="font-medium">{String(g.sourceType)}</p>
                      <p className="text-muted-foreground">
                        {String((g.course as { title?: string } | undefined)?.title ?? "")}
                      </p>
                    </div>
                    <Badge variant={g.passed ? "success" : "destructive"}>
                      {String(g.percentage)}%
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </PortalShell>
  );
}
