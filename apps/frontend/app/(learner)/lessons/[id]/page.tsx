"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Download, FileText, Lock, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";

export default function LessonPlayerPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const lessonQ = useQuery({
    queryKey: ["lesson", params.id],
    queryFn: () => lmsService.getLesson(params.id)
  });

  const lesson = lessonQ.data?.data as
    | {
        id: string;
        title: string;
        lessonType: string;
        contentMarkdown?: string;
        durationSeconds: number;
        videoStreamUrl?: string | null;
        topic?: { courseId: string; title: string };
        attachments?: Array<{ id: string; fileName: string; sizeBytes: number; downloadUrl: string }>;
        resources?: Array<{ id: string; title: string; url: string }>;
        progress?: { status: string; completionPct: number } | null;
      }
    | undefined;

  const streamQ = useQuery({
    queryKey: ["video-stream-meta", lesson?.videoStreamUrl],
    queryFn: async () => {
      const res = await fetch(lesson!.videoStreamUrl!);
      if (!res.ok) throw new Error("Unable to verify video token");
      return res.json() as Promise<{ mode: string; captions?: Array<{ start: number; end: number; text: string }> }>;
    },
    enabled: Boolean(lesson?.videoStreamUrl)
  });

  const completeMut = useMutation({
    mutationFn: () =>
      lmsService.recordLessonProgress(params.id, {
        completed: true,
        watchSeconds: lesson?.durationSeconds ?? 300
      }),
    onSuccess: () => {
      setStatusMessage("Lesson marked as completed! Next eligible lesson unlocked.");
      void queryClient.invalidateQueries({ queryKey: ["lesson", params.id] });
      if (lesson?.topic?.courseId) {
        void queryClient.invalidateQueries({ queryKey: ["course-progress", lesson.topic.courseId] });
      }
    }
  });

  const lockError = lessonQ.error instanceof ApiError ? lessonQ.error : null;

  return (
    <PortalShell title={lesson?.title ?? "Lesson Player"} subtitle={lesson?.topic?.title ?? "EduSphere Learning Player"}>
      {lockError ? (
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <Lock className="h-5 w-5" /> Lesson Locked or Inaccessible
            </CardTitle>
            <CardDescription>{lockError.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard">
              <Button variant="outline">Back to Dashboard</Button>
            </Link>
          </CardContent>
        </Card>
      ) : lessonQ.isLoading || !lesson ? (
        <div className="h-64 animate-pulse rounded-xl border border-border bg-card" />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {lesson.topic?.courseId ? (
              <Link href={`/courses/${lesson.topic.courseId}`}>
                <Button variant="outline" size="sm">
                  <ArrowLeft className="h-4 w-4" /> Back to Course
                </Button>
              </Link>
            ) : <div />}

            <div className="flex items-center gap-3">
              <Badge variant={lesson.progress?.status === "COMPLETED" ? "success" : "secondary"}>
                {lesson.progress?.status ?? "NOT_STARTED"}
              </Badge>
              <Button
                onClick={() => completeMut.mutate()}
                disabled={completeMut.isPending || lesson.progress?.status === "COMPLETED"}
              >
                <CheckCircle2 className="h-4 w-4" />
                {lesson.progress?.status === "COMPLETED"
                  ? "Completed"
                  : completeMut.isPending
                    ? "Saving..."
                    : "Mark Lesson Complete"}
              </Button>
            </div>
          </div>

          {statusMessage ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {statusMessage}
            </div>
          ) : null}

          {lesson.videoStreamUrl ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Video className="h-4 w-4 text-primary" /> Token-Gated Video Stream ({streamQ.data?.mode ?? "VERIFYING"})
                </CardTitle>
                <CardDescription>
                  Playback authorized with short-lived HMAC-SHA256 token tied to your enrollment.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded-lg bg-slate-950 p-6 text-slate-100">
                  <p className="text-xs uppercase tracking-wider text-slate-400">Signed Stream Active</p>
                  <p className="mt-1 text-lg font-semibold">{lesson.title}</p>
                  <div className="mt-4 space-y-1.5 border-t border-slate-800 pt-3 text-xs text-slate-300">
                    {(streamQ.data?.captions ?? []).map((cap, idx) => (
                      <p key={idx}>
                        [{cap.start}s–{cap.end}s] {cap.text}
                      </p>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="h-4 w-4 text-primary" /> Lesson Content
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {lesson.contentMarkdown ?? "No written notes provided for this lesson."}
              </div>
            </CardContent>
          </Card>

          {(lesson.attachments?.length ?? 0) > 0 || (lesson.resources?.length ?? 0) > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Attachments & Reference Materials</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {lesson.attachments?.map((att) => (
                  <a
                    key={att.id}
                    href={att.downloadUrl}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/50"
                  >
                    <span>{att.fileName}</span>
                    <span className="flex items-center gap-1 text-xs text-primary">
                      <Download className="h-3.5 w-3.5" /> Signed Download
                    </span>
                  </a>
                ))}
                {lesson.resources?.map((res) => (
                  <a
                    key={res.id}
                    href={res.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-lg border border-border px-3 py-2 text-sm text-primary hover:underline"
                  >
                    {res.title}
                  </a>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </PortalShell>
  );
}
