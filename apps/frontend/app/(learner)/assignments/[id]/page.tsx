"use client";

import React, { useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";

export default function AssignmentSubmissionPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [submissionText, setSubmissionText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const assignQ = useQuery({
    queryKey: ["assignment", params.id],
    queryFn: () => lmsService.getAssignment(params.id)
  });

  const submitMut = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      if (submissionText.trim()) fd.append("submissionText", submissionText.trim());
      if (file) fd.append("file", file);
      return lmsService.submitAssignment(params.id, fd);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setMessage("Assignment submitted and queued for assessor review!");
      setSubmissionText("");
      setFile(null);
      void queryClient.invalidateQueries({ queryKey: ["assignment", params.id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Submission failed.");
    }
  });

  const assignment = assignQ.data?.data as
    | {
        id: string;
        title: string;
        instructions: string;
        maxScore: number;
        passingScore: number;
        rubric?: {
          title: string;
          criteria: Array<{ id: string; title: string; maxPoints: number; weight: number }>;
        } | null;
        mySubmissions: Array<{
          id: string;
          attemptNumber: number;
          status: string;
          submittedAt: string;
          grades: Array<{ score: number; maxScore: number; percentage: number; passed: boolean }>;
          feedbackEntries: Array<{ summary: string; strengths?: string; improvements?: string }>;
        }>;
      }
    | undefined;

  return (
    <PortalShell
      title={assignment?.title ?? "Assignment"}
      subtitle="Submit work for rubric evaluation and review assessor feedback."
    >
      {message ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}
      {errorMsg ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {assignQ.isLoading || !assignment ? (
        <div className="h-56 animate-pulse rounded-xl border border-border bg-card" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>Instructions</CardTitle>
                <CardDescription>
                  Max Score: {assignment.maxScore} pts • Passing: {assignment.passingScore} pts
                </CardDescription>
              </CardHeader>
              <CardContent className="text-sm whitespace-pre-wrap">{assignment.instructions}</CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Upload Submission</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="sub-text">Written Summary / Notes</Label>
                  <Textarea
                    id="sub-text"
                    rows={4}
                    placeholder="Summarize your solution architecture or notes..."
                    value={submissionText}
                    onChange={(e) => setSubmissionText(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sub-file">Attachment (PDF, Markdown, Text, or ZIP)</Label>
                  <Input
                    id="sub-file"
                    type="file"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </div>
                <Button onClick={() => submitMut.mutate()} disabled={submitMut.isPending}>
                  <Upload className="h-4 w-4" />
                  {submitMut.isPending ? "Uploading..." : "Submit Assignment"}
                </Button>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-5">
            {assignment.rubric ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{assignment.rubric.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {assignment.rubric.criteria.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded border border-border p-2.5">
                      <span className="font-medium">{c.title}</span>
                      <span className="text-muted-foreground">{c.maxPoints} pts (w={c.weight})</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Submission History</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {assignment.mySubmissions.length === 0 ? (
                  <p className="text-muted-foreground">No submissions yet.</p>
                ) : (
                  assignment.mySubmissions.map((s) => (
                    <div key={s.id} className="space-y-2 rounded-lg border border-border p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">Attempt #{s.attemptNumber}</span>
                        <Badge variant={s.status === "GRADED" ? "success" : "secondary"}>{s.status}</Badge>
                      </div>
                      {s.grades[0] ? (
                        <p className="font-semibold text-primary">
                          Grade: {s.grades[0].score} / {s.grades[0].maxScore} ({s.grades[0].percentage}%)
                        </p>
                      ) : null}
                      {s.feedbackEntries[0] ? (
                        <p className="text-muted-foreground">{s.feedbackEntries[0].summary}</p>
                      ) : null}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
