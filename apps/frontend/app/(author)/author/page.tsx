"use client";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCode2, GitBranch, Rocket, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { apiClient, ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";
import { createCourseFormSchema, CreateCourseFormValues } from "@/validators/schemas";

export default function CourseAuthorPortalPage() {
  const queryClient = useQueryClient();
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [changelog, setChangelog] = useState("Curriculum structure and quiz enhancements");
  const [csvContent, setCsvContent] = useState(
    'prompt,question_type,points,options,correct_labels\n"What does HTTP 409 mean?",SINGLE_CHOICE,10,Conflict|Created|Forbidden,A'
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const form = useForm<CreateCourseFormValues>({
    resolver: zodResolver(createCourseFormSchema),
    defaultValues: {
      title: "",
      slug: "",
      subtitle: "",
      description: "",
      level: "INTERMEDIATE",
      priceCents: 0,
      passingScorePct: 70,
      requireSequential: true
    }
  });

  const coursesQ = useQuery({
    queryKey: ["author-courses"],
    queryFn: () => lmsService.listCourses({ mine: true })
  });
  const courses = coursesQ.data?.data ?? [];
  const activeCourseId = selectedCourseId || courses[0]?.id || "";

  const historyQ = useQuery({
    queryKey: ["course-history", activeCourseId],
    queryFn: () =>
      apiClient.get<{
        versions: Array<{ id: string; versionNumber: number; status: string; changelog: string; createdAt: string }>;
        changes: Array<{ id: string; changeType: string; summary: string; createdAt: string }>;
      }>(`/courses/${activeCourseId}/history`),
    enabled: Boolean(activeCourseId)
  });

  const createCourseMut = useMutation({
    mutationFn: (vals: CreateCourseFormValues) => lmsService.createCourse(vals),
    onSuccess: (res) => {
      setErrorMsg(null);
      setStatusMsg(`Draft course '${res.data.title}' created!`);
      setSelectedCourseId(res.data.id);
      form.reset();
      void queryClient.invalidateQueries({ queryKey: ["author-courses"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Could not create course.")
  });

  const versionMut = useMutation({
    mutationFn: () => apiClient.post(`/courses/${activeCourseId}/versions`, { changelog }),
    onSuccess: () => {
      setErrorMsg(null);
      setStatusMsg("New course version snapshot saved.");
      void queryClient.invalidateQueries({ queryKey: ["course-history", activeCourseId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Versioning failed.")
  });

  const publishMut = useMutation({
    mutationFn: () => lmsService.publishCourse(activeCourseId, changelog),
    onSuccess: () => {
      setErrorMsg(null);
      setStatusMsg("Course published and version snapshot promoted!");
      void queryClient.invalidateQueries({ queryKey: ["author-courses"] });
      void queryClient.invalidateQueries({ queryKey: ["course-history", activeCourseId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Publishing failed.")
  });

  const csvImportMut = useMutation({
    mutationFn: () =>
      apiClient.post<{ validRows: number; jobId: string }>(`/imports/courses/${activeCourseId}/csv`, {
        importType: "QUESTIONS",
        csvContent
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setStatusMsg(`CSV validated (${res.data.validRows} rows) and queued via BullMQ (${res.data.jobId}).`);
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "CSV validation failed.")
  });

  return (
    <PortalShell
      title="Course Authoring Workspace"
      subtitle="Create courses, manage drafts, snapshot versions, validate CSV imports, and publish."
      allowedRoles={["COURSE_AUTHOR", "INSTRUCTOR", "ADMIN"]}
    >
      {statusMsg ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {statusMsg}
        </div>
      ) : null}
      {errorMsg ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileCode2 className="h-4 w-4 text-primary" /> Create Draft Course
            </CardTitle>
            <CardDescription>Initializes v1 CourseVersion and change history.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit((v) => createCourseMut.mutate(v))} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="c-title">Course Title</Label>
                  <Input id="c-title" placeholder="API Security Fundamentals" {...form.register("title")} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="c-slug">URL Slug</Label>
                  <Input id="c-slug" placeholder="api-security-fundamentals" {...form.register("slug")} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="c-desc">Description</Label>
                <Textarea id="c-desc" rows={3} {...form.register("description")} />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="c-level">Level</Label>
                  <select id="c-level" className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm" {...form.register("level")}>
                    <option value="BEGINNER">Beginner</option>
                    <option value="INTERMEDIATE">Intermediate</option>
                    <option value="ADVANCED">Advanced</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="c-price">Price (Cents)</Label>
                  <Input id="c-price" type="number" {...form.register("priceCents", { valueAsNumber: true })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="c-pass">Passing %</Label>
                  <Input id="c-pass" type="number" {...form.register("passingScorePct", { valueAsNumber: true })} />
                </div>
              </div>
              <Button type="submit" disabled={createCourseMut.isPending}>
                {createCourseMut.isPending ? "Creating..." : "Create Draft Course"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <GitBranch className="h-4 w-4 text-primary" /> Versioning & Publishing Governance
            </CardTitle>
            <CardDescription>Select an owned course to snapshot versions or publish.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <select
              aria-label="Select course for versioning"
              className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
              value={activeCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} [{c.status}]
                </option>
              ))}
            </select>

            <Input
              placeholder="Version changelog summary..."
              value={changelog}
              onChange={(e) => setChangelog(e.target.value)}
            />

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!activeCourseId || versionMut.isPending}
                onClick={() => versionMut.mutate()}
              >
                Snapshot New Version
              </Button>
              <Button
                disabled={!activeCourseId || publishMut.isPending}
                onClick={() => publishMut.mutate()}
              >
                <Rocket className="h-4 w-4" /> Publish Course
              </Button>
            </div>

            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <p className="font-semibold text-foreground">Version & Change History</p>
              {(historyQ.data?.data?.versions ?? []).slice(0, 4).map((v) => (
                <div key={v.id} className="flex items-center justify-between rounded border border-border p-2">
                  <span>
                    v{v.versionNumber} — {v.changelog}
                  </span>
                  <Badge variant={v.status === "PUBLISHED" ? "success" : "secondary"}>{v.status}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4 text-primary" /> Bulk Question CSV Import (FastAPI Pandas + BullMQ)
            </CardTitle>
            <CardDescription>
              CSV rows are validated by the Python Pandas processor before queuing async import.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              rows={4}
              className="font-mono text-xs"
              value={csvContent}
              onChange={(e) => setCsvContent(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={!activeCourseId || csvImportMut.isPending}
              onClick={() => csvImportMut.mutate()}
            >
              Validate & Queue CSV Import
            </Button>
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}
