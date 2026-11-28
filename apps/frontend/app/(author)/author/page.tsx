"use client";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ClipboardCheck, FileCode2, GitBranch, HelpCircle, Layers, Rocket, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";
import { createCourseFormSchema, CreateCourseFormValues } from "@/validators/schemas";

interface SyllabusTopic {
  id: string;
  title: string;
  lessons: Array<{ id: string; title: string; lessonType: string }>;
}

interface CourseDetailShape {
  topics?: SyllabusTopic[];
  assessments?: Array<{ id: string; title: string }>;
  assignments?: Array<{ id: string; title: string; maxScore: number }>;
}

export default function CourseAuthorPortalPage() {
  const queryClient = useQueryClient();
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [changelog, setChangelog] = useState("Curriculum structure and quiz enhancements");
  const [importType, setImportType] = useState<"QUESTIONS" | "LESSONS" | "ENROLLMENTS">("QUESTIONS");
  const [csvContent, setCsvContent] = useState(
    'prompt,question_type,points,options,correct_labels\n"What does HTTP 409 mean?",SINGLE_CHOICE,10,Conflict|Created|Forbidden,A'
  );
  const [topicTitle, setTopicTitle] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonType, setLessonType] = useState<"TEXT" | "VIDEO" | "DOCUMENT">("TEXT");
  const [lessonContent, setLessonContent] = useState("");
  const [assessTitle, setAssessTitle] = useState("");
  const [selectedAssessmentId, setSelectedAssessmentId] = useState("");
  const [qPrompt, setQPrompt] = useState("");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [correctOpt, setCorrectOpt] = useState<"A" | "B" | "C">("A");
  const [assignTitle, setAssignTitle] = useState("");
  const [assignInstructions, setAssignInstructions] = useState("");
  const [rubricTitle, setRubricTitle] = useState("Technical Mastery Rubric");
  const [crit1Title, setCrit1Title] = useState("Architecture & Design");
  const [crit2Title, setCrit2Title] = useState("Verification & Clarity");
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

  const courseDetailQ = useQuery({
    queryKey: ["author-course-detail", activeCourseId],
    queryFn: () => lmsService.getCourse(activeCourseId),
    enabled: Boolean(activeCourseId)
  });
  const detail = (courseDetailQ.data?.data ?? {}) as CourseDetailShape;
  const topics = detail.topics ?? [];
  const assessments = detail.assessments ?? [];
  const assignments = detail.assignments ?? [];
  const activeTopicId = selectedTopicId && topics.some((t) => t.id === selectedTopicId) ? selectedTopicId : topics[0]?.id || "";
  const activeAssessmentId =
    selectedAssessmentId && assessments.some((a) => a.id === selectedAssessmentId)
      ? selectedAssessmentId
      : assessments[0]?.id || "";

  const historyQ = useQuery({
    queryKey: ["course-history", activeCourseId],
    queryFn: () => lmsService.getCourseHistory(activeCourseId),
    enabled: Boolean(activeCourseId)
  });

  const invalidateCourse = () => {
    void queryClient.invalidateQueries({ queryKey: ["author-course-detail", activeCourseId] });
    void queryClient.invalidateQueries({ queryKey: ["course-history", activeCourseId] });
  };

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
    mutationFn: () => lmsService.createCourseVersion(activeCourseId, changelog),
    onSuccess: () => {
      setErrorMsg(null);
      setStatusMsg("New course version snapshot saved.");
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Versioning failed.")
  });

  const publishMut = useMutation({
    mutationFn: () => lmsService.publishCourse(activeCourseId, changelog),
    onSuccess: () => {
      setErrorMsg(null);
      setStatusMsg("Course published and version snapshot promoted!");
      void queryClient.invalidateQueries({ queryKey: ["author-courses"] });
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Publishing failed.")
  });

  const addTopicMut = useMutation({
    mutationFn: () => lmsService.createTopic(activeCourseId, { title: topicTitle }),
    onSuccess: () => {
      setErrorMsg(null);
      setTopicTitle("");
      setStatusMsg("Topic added to curriculum.");
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Failed to add topic.")
  });

  const addLessonMut = useMutation({
    mutationFn: () =>
      lmsService.createLesson(activeTopicId, {
        title: lessonTitle,
        lessonType,
        ...(lessonType === "VIDEO"
          ? { videoAssetKey: lessonContent.trim() || "sample-lecture.mp4", durationSeconds: 600 }
          : { contentMarkdown: lessonContent.trim() || `# ${lessonTitle}\n\nAuthor notes ready.` }),
        isRequired: true,
        isPublished: true
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setLessonTitle("");
      setLessonContent("");
      setStatusMsg("Lesson added to selected topic.");
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Failed to add lesson.")
  });

  const createAssessMut = useMutation({
    mutationFn: () =>
      lmsService.createAssessment(activeCourseId, {
        title: assessTitle,
        policy: { maxAttempts: 3, passingScorePct: 70, showCorrectAfterSubmit: true }
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setAssessTitle("");
      if (typeof res.data.id === "string") setSelectedAssessmentId(res.data.id);
      setStatusMsg("Assessment created. You can now add MCQ questions below.");
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Failed to create assessment.")
  });

  const addQuestionMut = useMutation({
    mutationFn: () => {
      const options = [
        { label: "A", optionText: optA.trim(), isCorrect: correctOpt === "A" },
        { label: "B", optionText: optB.trim(), isCorrect: correctOpt === "B" },
        ...(optC.trim() ? [{ label: "C", optionText: optC.trim(), isCorrect: correctOpt === "C" }] : [])
      ];
      return lmsService.addAssessmentQuestions(activeAssessmentId, [
        {
          prompt: qPrompt.trim(),
          questionType: "SINGLE_CHOICE",
          points: 10,
          options
        }
      ]);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setQPrompt("");
      setOptA("");
      setOptB("");
      setOptC("");
      setStatusMsg("MCQ question saved to assessment.");
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Failed to add question.")
  });

  const createAssignMut = useMutation({
    mutationFn: () =>
      lmsService.createAssignment(activeCourseId, {
        title: assignTitle.trim(),
        instructions: assignInstructions.trim(),
        maxScore: 100,
        passingScore: 70,
        rubric: {
          title: rubricTitle.trim() || "Grading Rubric",
          passingPoints: 70,
          criteria: [
            { title: crit1Title.trim() || "Criterion 1", maxPoints: 50, weight: 1 },
            { title: crit2Title.trim() || "Criterion 2", maxPoints: 50, weight: 1 }
          ]
        }
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setAssignTitle("");
      setAssignInstructions("");
      setStatusMsg("Assignment and weighted rubric created.");
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Failed to create assignment.")
  });

  const csvImportMut = useMutation({
    mutationFn: () => lmsService.importCourseCsv(activeCourseId, importType, csvContent),
    onSuccess: (res) => {
      setErrorMsg(null);
      setStatusMsg(`CSV validated (${res.data.validRows} rows) and queued via BullMQ (${res.data.jobId}).`);
      invalidateCourse();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "CSV validation failed.")
  });

  return (
    <PortalShell
      title="Course Authoring Workspace"
      subtitle="Create courses, design curriculum topics & lessons, author quizzes/rubrics, validate CSV imports, and publish."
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
            <CardDescription>Select an owned course to snapshot versions, inspect reviews, or publish.</CardDescription>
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
              <p className="font-semibold text-foreground">Version & Editorial Review History</p>
              {(historyQ.data?.data?.versions ?? []).slice(0, 3).map((v) => (
                <div key={v.id} className="flex items-center justify-between rounded border border-border p-2">
                  <span>
                    v{v.versionNumber} — {v.changelog}
                  </span>
                  <Badge variant={v.status === "PUBLISHED" ? "success" : "secondary"}>{v.status}</Badge>
                </div>
              ))}
              {(historyQ.data?.data?.reviews ?? []).slice(0, 2).map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded border border-border bg-secondary/30 p-2">
                  <span>
                    Review by {r.reviewer?.fullName ?? "Reviewer"}: {r.notes ?? "No notes"}
                  </span>
                  <Badge variant={r.decision === "APPROVED" ? "success" : "warning"}>{r.decision}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-primary" /> Topics & Lessons Builder
            </CardTitle>
            <CardDescription>Add curriculum sections and text/video/document lessons.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="New topic title..."
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
              />
              <Button
                disabled={!activeCourseId || topicTitle.trim().length < 2 || addTopicMut.isPending}
                onClick={() => addTopicMut.mutate()}
              >
                Add Topic
              </Button>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-xs font-semibold">Add Lesson to Topic</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  aria-label="Target topic"
                  className="h-9 rounded-md border border-input bg-card px-2 text-sm"
                  value={activeTopicId}
                  onChange={(e) => setSelectedTopicId(e.target.value)}
                >
                  {topics.length === 0 ? <option value="">Create a topic first</option> : null}
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Lesson type"
                  className="h-9 rounded-md border border-input bg-card px-2 text-sm"
                  value={lessonType}
                  onChange={(e) => setLessonType(e.target.value as "TEXT" | "VIDEO" | "DOCUMENT")}
                >
                  <option value="TEXT">Text / Markdown</option>
                  <option value="VIDEO">Video Lesson</option>
                  <option value="DOCUMENT">Document Reference</option>
                </select>
              </div>
              <Input
                placeholder="Lesson title..."
                value={lessonTitle}
                onChange={(e) => setLessonTitle(e.target.value)}
              />
              <Textarea
                rows={2}
                placeholder={lessonType === "VIDEO" ? "Video asset key (e.g. demo-lecture.mp4)" : "Markdown lesson content..."}
                value={lessonContent}
                onChange={(e) => setLessonContent(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={!activeTopicId || lessonTitle.trim().length < 2 || addLessonMut.isPending}
                onClick={() => addLessonMut.mutate()}
              >
                Add Lesson
              </Button>
            </div>

            <div className="space-y-1 border-t border-border pt-3 text-xs">
              <p className="font-semibold flex items-center gap-1">
                <BookOpen className="h-3.5 w-3.5 text-primary" /> Current Syllabus ({topics.length} topics)
              </p>
              <div className="max-h-36 space-y-1.5 overflow-y-auto">
                {topics.map((t) => (
                  <div key={t.id} className="rounded border border-border p-2">
                    <p className="font-medium">{t.title}</p>
                    <p className="text-muted-foreground">
                      {t.lessons.length} lessons: {t.lessons.map((l) => l.title).join(", ") || "None yet"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HelpCircle className="h-4 w-4 text-primary" /> Assessment & MCQ Question Authoring
            </CardTitle>
            <CardDescription>Create quizzes and author multi-option MCQs.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="New quiz / exam title..."
                value={assessTitle}
                onChange={(e) => setAssessTitle(e.target.value)}
              />
              <Button
                disabled={!activeCourseId || assessTitle.trim().length < 3 || createAssessMut.isPending}
                onClick={() => createAssessMut.mutate()}
              >
                Create Quiz
              </Button>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <select
                aria-label="Target assessment"
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
                value={activeAssessmentId}
                onChange={(e) => setSelectedAssessmentId(e.target.value)}
              >
                {assessments.length === 0 ? <option value="">Create an assessment first</option> : null}
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Question prompt..."
                value={qPrompt}
                onChange={(e) => setQPrompt(e.target.value)}
              />
              <div className="grid gap-2 sm:grid-cols-3">
                <Input placeholder="Option A *" value={optA} onChange={(e) => setOptA(e.target.value)} />
                <Input placeholder="Option B *" value={optB} onChange={(e) => setOptB(e.target.value)} />
                <Input placeholder="Option C (optional)" value={optC} onChange={(e) => setOptC(e.target.value)} />
              </div>
              <div className="flex items-center gap-3">
                <Label htmlFor="correct-opt" className="text-xs">Correct Option:</Label>
                <select
                  id="correct-opt"
                  className="h-8 rounded border border-input bg-card px-2 text-xs"
                  value={correctOpt}
                  onChange={(e) => setCorrectOpt(e.target.value as "A" | "B" | "C")}
                >
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!activeAssessmentId || qPrompt.trim().length < 3 || !optA.trim() || !optB.trim() || addQuestionMut.isPending}
                  onClick={() => addQuestionMut.mutate()}
                >
                  Add MCQ Question
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardCheck className="h-4 w-4 text-primary" /> Assignment & Rubric Authoring
            </CardTitle>
            <CardDescription>
              Author practical assignments with weighted rubric criteria ({assignments.length} configured).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              placeholder="Assignment title..."
              value={assignTitle}
              onChange={(e) => setAssignTitle(e.target.value)}
            />
            <Textarea
              rows={2}
              placeholder="Submission instructions (minimum 10 characters)..."
              value={assignInstructions}
              onChange={(e) => setAssignInstructions(e.target.value)}
            />
            <div className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="Rubric title" value={rubricTitle} onChange={(e) => setRubricTitle(e.target.value)} />
              <Input placeholder="Criterion 1 (50 pts)" value={crit1Title} onChange={(e) => setCrit1Title(e.target.value)} />
              <Input placeholder="Criterion 2 (50 pts)" value={crit2Title} onChange={(e) => setCrit2Title(e.target.value)} />
            </div>
            <Button
              variant="outline"
              disabled={!activeCourseId || assignTitle.trim().length < 3 || assignInstructions.trim().length < 10 || createAssignMut.isPending}
              onClick={() => createAssignMut.mutate()}
            >
              Create Assignment & Rubric
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4 text-primary" /> Bulk Question CSV Import (FastAPI Pandas + BullMQ)
            </CardTitle>
            <CardDescription>
              CSV rows are validated by the Python Pandas processor before queuing async import.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <select
              aria-label="CSV import type"
              className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
              value={importType}
              onChange={(e) => {
                const next = e.target.value as "QUESTIONS" | "LESSONS" | "ENROLLMENTS";
                setImportType(next);
                if (next === "LESSONS") {
                  setCsvContent('topic_title,lesson_title,lesson_type,duration_seconds\n"Module 1","Intro Video",VIDEO,420');
                } else if (next === "ENROLLMENTS") {
                  setCsvContent('email,cohort_code\n"learner2@edusphere.local",COHORT-2026-Q4');
                } else {
                  setCsvContent(
                    'prompt,question_type,points,options,correct_labels\n"What does HTTP 409 mean?",SINGLE_CHOICE,10,Conflict|Created|Forbidden,A'
                  );
                }
              }}
            >
              <option value="QUESTIONS">QUESTIONS</option>
              <option value="LESSONS">LESSONS</option>
              <option value="ENROLLMENTS">ENROLLMENTS</option>
            </select>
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
