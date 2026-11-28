"use client";

import React, { useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Play, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";

interface QuestionItem {
  questionId: string;
  prompt: string;
  questionType: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "TRUE_FALSE";
  points: number;
  options: Array<{ id: string; label: string; optionText: string }>;
}

export default function AssessmentPage() {
  const params = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gradedResult, setGradedResult] = useState<Record<string, unknown> | null>(null);

  const assessQ = useQuery({
    queryKey: ["assessment", params.id],
    queryFn: () => lmsService.getAssessment(params.id)
  });

  const startMut = useMutation({
    mutationFn: () => lmsService.startAttempt(params.id),
    onSuccess: (res) => {
      setErrorMsg(null);
      setGradedResult(null);
      const attempt = (res.data as { attempt: { id: string } }).attempt;
      setActiveAttemptId(attempt.id);
      void queryClient.invalidateQueries({ queryKey: ["assessment", params.id] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Could not start attempt.");
    }
  });

  const submitMut = useMutation({
    mutationFn: () =>
      lmsService.submitAttempt(activeAttemptId!, {
        answers: Object.entries(selections).map(([questionId, selectedOptionIds]) => ({
          questionId,
          selectedOptionIds
        }))
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setActiveAttemptId(null);
      setGradedResult((res.data as { result: Record<string, unknown> }).result);
      void queryClient.invalidateQueries({ queryKey: ["assessment", params.id] });
      void queryClient.invalidateQueries({ queryKey: ["my-grades"] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : "Failed to submit assessment.");
    }
  });

  const assessment = assessQ.data?.data as
    | {
        id: string;
        title: string;
        description?: string;
        instructions?: string;
        policy?: { maxAttempts: number; passingScorePct: number; timeLimitMinutes?: number | null };
        questions: QuestionItem[];
        myAttempts: Array<{
          id: string;
          attemptNumber: number;
          status: string;
          result?: { rawScore: number; maxScore: number; percentage: number; passed: boolean } | null;
        }>;
      }
    | undefined;

  function toggleOption(question: QuestionItem, optionId: string) {
    setSelections((prev) => {
      const current = prev[question.questionId] ?? [];
      if (question.questionType === "MULTIPLE_CHOICE") {
        return {
          ...prev,
          [question.questionId]: current.includes(optionId)
            ? current.filter((id) => id !== optionId)
            : [...current, optionId]
        };
      }
      return { ...prev, [question.questionId]: [optionId] };
    });
  }

  return (
    <PortalShell
      title={assessment?.title ?? "Assessment"}
      subtitle={assessment?.description ?? "Deterministic MCQ evaluation with server-enforced policies"}
    >
      {errorMsg ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      ) : null}

      {gradedResult ? (
        <Card className="mb-6 border-emerald-200 bg-emerald-50/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-emerald-900">
              <CheckCircle2 className="h-5 w-5" /> Assessment Graded
            </CardTitle>
            <CardDescription className="text-emerald-800">
              Score: {String(gradedResult.rawScore)} / {String(gradedResult.maxScore)} ({String(gradedResult.percentage)}%) —{" "}
              {gradedResult.passed ? "PASSED" : "DID NOT PASS"}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {assessQ.isLoading || !assessment ? (
        <div className="h-56 animate-pulse rounded-xl border border-border bg-card" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {!activeAttemptId ? (
              <Card>
                <CardHeader>
                  <CardTitle>Ready to Begin</CardTitle>
                  <CardDescription>{assessment.instructions}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2 text-xs">
                    <Badge variant="secondary">Questions: {assessment.questions.length}</Badge>
                    <Badge variant="secondary">Max Attempts: {assessment.policy?.maxAttempts ?? 3}</Badge>
                    <Badge variant="secondary">Passing Score: {assessment.policy?.passingScorePct ?? 70}%</Badge>
                  </div>
                  <Button onClick={() => startMut.mutate()} disabled={startMut.isPending}>
                    <Play className="h-4 w-4" />
                    {startMut.isPending ? "Starting Attempt..." : "Start Assessment Attempt"}
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                {assessment.questions.map((q, idx) => {
                  const chosen = selections[q.questionId] ?? [];
                  return (
                    <Card key={q.questionId}>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-muted-foreground">
                            Question {idx + 1} • {q.questionType.replace("_", " ")}
                          </span>
                          <Badge variant="secondary">{q.points} pts</Badge>
                        </div>
                        <CardTitle className="text-base">{q.prompt}</CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {q.options.map((opt) => {
                          const checked = chosen.includes(opt.id);
                          return (
                            <label
                              key={opt.id}
                              className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors ${
                                checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                              }`}
                            >
                              <input
                                type={q.questionType === "MULTIPLE_CHOICE" ? "checkbox" : "radio"}
                                name={`q-${q.questionId}`}
                                checked={checked}
                                onChange={() => toggleOption(q, opt.id)}
                              />
                              <span className="font-mono text-xs text-muted-foreground">{opt.label}.</span>
                              <span>{opt.optionText}</span>
                            </label>
                          );
                        })}
                      </CardContent>
                    </Card>
                  );
                })}
                <Button
                  size="lg"
                  onClick={() => submitMut.mutate()}
                  disabled={submitMut.isPending}
                >
                  <Send className="h-4 w-4" />
                  {submitMut.isPending ? "Grading..." : "Submit Assessment"}
                </Button>
              </div>
            )}
          </div>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-base">Attempt History</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {assessment.myAttempts.length === 0 ? (
                <p className="text-xs text-muted-foreground">No prior attempts yet.</p>
              ) : (
                assessment.myAttempts.map((att) => (
                  <div key={att.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-xs">
                    <div>
                      <p className="font-medium">Attempt #{att.attemptNumber}</p>
                      <p className="text-muted-foreground">{att.status}</p>
                    </div>
                    {att.result ? (
                      <Badge variant={att.result.passed ? "success" : "destructive"}>
                        {att.result.percentage}%
                      </Badge>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </PortalShell>
  );
}
