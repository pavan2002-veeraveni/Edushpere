"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { lmsService } from "@/services/lms.service";
import { RoleName } from "@/types/api";

const ALL_ROLES: RoleName[] = ["LEARNER", "INSTRUCTOR", "COURSE_AUTHOR", "ASSESSOR", "ADMIN"];

export default function AdminPortalPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const summaryQ = useQuery({ queryKey: ["admin-summary"], queryFn: lmsService.platformSummary });
  const cohortQ = useQuery({
    queryKey: ["admin-cohort"],
    queryFn: () => lmsService.cohortAnalytics("COHORT-2026-Q4")
  });
  const usersQ = useQuery({
    queryKey: ["admin-users", search],
    queryFn: () => lmsService.listUsers(search || undefined)
  });
  const auditQ = useQuery({ queryKey: ["admin-audit"], queryFn: lmsService.auditLogs });
  const jobsQ = useQuery({ queryKey: ["admin-jobs"], queryFn: lmsService.backgroundJobs });

  const roleMut = useMutation({
    mutationFn: ({ userId, roles }: { userId: string; roles: string[] }) =>
      lmsService.updateUserRoles(userId, roles),
    onSuccess: () => {
      setNotice("User role assignment updated.");
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
    }
  });

  const retryMut = useMutation({
    mutationFn: (jobId: string) => lmsService.retryJob(jobId),
    onSuccess: () => {
      setNotice("Background job re-enqueued.");
      void queryClient.invalidateQueries({ queryKey: ["admin-jobs"] });
    }
  });

  const summary = summaryQ.data?.data ?? {};
  const cohort = cohortQ.data?.data as
    | {
        learner_count?: number;
        mean_score_pct?: number;
        median_score_pct?: number;
        score_bands?: Record<string, number>;
      }
    | undefined;
  const bandChartData = cohort?.score_bands
    ? Object.entries(cohort.score_bands).map(([band, count]) => ({ band, count }))
    : [];

  const users = usersQ.data?.data ?? [];
  const logs = auditQ.data?.data ?? [];
  const jobs = jobsQ.data?.data?.jobs ?? [];

  return (
    <PortalShell
      title="Administrator Console"
      subtitle="Platform governance, RBAC role management, cohort analytics, BullMQ jobs, and audit logs."
      allowedRoles={["ADMIN"]}
    >
      {notice ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Users</CardDescription>
            <CardTitle className="text-2xl">{summary.totalUsers ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Published Courses</CardDescription>
            <CardTitle className="text-2xl">{summary.publishedCourses ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Enrollments</CardDescription>
            <CardTitle className="text-2xl">{summary.totalEnrollments ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Certificates</CardDescription>
            <CardTitle className="text-2xl">{summary.totalCertificates ?? 0}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pending Grading</CardDescription>
            <CardTitle className="text-2xl text-amber-600">{summary.pendingSubmissions ?? 0}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-primary" /> Cohort Score Distribution (COHORT-2026-Q4)
            </CardTitle>
            <CardDescription>
              Mean: {cohort?.mean_score_pct ?? "—"}% • Median: {cohort?.median_score_pct ?? "—"}%
            </CardDescription>
          </CardHeader>
          <CardContent className="h-60">
            {bandChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bandChartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="band" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" name="Learners" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">No cohort scores available.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-primary" /> User & RBAC Role Management
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              placeholder="Search users by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="max-h-60 space-y-2 overflow-y-auto">
              {users.map((u) => {
                const roles = (u.roles as string[]) ?? [];
                return (
                  <div key={String(u.id)} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2.5 text-xs">
                    <div>
                      <p className="font-semibold">{String(u.fullName)}</p>
                      <p className="text-muted-foreground">{String(u.email)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Primary role for ${String(u.email)}`}
                        className="h-8 rounded border border-input bg-card px-2 text-xs"
                        value={roles[0] ?? "LEARNER"}
                        onChange={(e) =>
                          roleMut.mutate({ userId: String(u.id), roles: [e.target.value] })
                        }
                      >
                        {ALL_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <Badge variant={u.status === "ACTIVE" ? "success" : "destructive"}>
                        {String(u.status)}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" /> Security & Domain Audit Logs
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-64 space-y-2 overflow-y-auto text-xs">
            {logs.length === 0 ? (
              <p className="text-muted-foreground">No audit entries logged yet.</p>
            ) : (
              logs.slice(0, 15).map((log) => (
                <div key={String(log.id)} className="flex items-center justify-between rounded border border-border p-2">
                  <div>
                    <p className="font-medium">{String(log.action)}</p>
                    <p className="text-muted-foreground">
                      {String(log.resourceType)} • {String((log.actor as { email?: string } | null)?.email ?? "system")}
                    </p>
                  </div>
                  <span className="text-muted-foreground">
                    {new Date(String(log.createdAt)).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <RefreshCw className="h-4 w-4 text-primary" /> BullMQ Background Jobs & DLQ
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-64 space-y-2 overflow-y-auto text-xs">
            {jobs.length === 0 ? (
              <p className="text-muted-foreground">No background job records yet.</p>
            ) : (
              jobs.slice(0, 15).map((job) => (
                <div key={String(job.id)} className="flex items-center justify-between rounded border border-border p-2">
                  <div>
                    <p className="font-medium">
                      {String(job.queueName)} :: {String(job.jobName)}
                    </p>
                    <p className="text-muted-foreground">Attempts: {String(job.attemptsMade)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        job.status === "COMPLETED"
                          ? "success"
                          : job.status === "FAILED" || job.status === "DEAD_LETTER"
                            ? "destructive"
                            : "secondary"
                      }
                    >
                      {String(job.status)}
                    </Badge>
                    {(job.status === "FAILED" || job.status === "DEAD_LETTER") && (
                      <Button size="sm" variant="outline" onClick={() => retryMut.mutate(String(job.jobId))}>
                        Retry
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}
