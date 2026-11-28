"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, Download, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";

export default function AssessorPortalPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState("");
  const [scores, setScores] = useState<Record<string, number>>({});
  const [directScore, setDirectScore] = useState(85);
  const [summary, setSummary] = useState("");
  const [strengths, setStrengths] = useState("");
  const [improvements, setImprovements] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const queueQ = useQuery({
    queryKey: ["assessor-submissions"],
    queryFn: () => lmsService.listSubmissions()
  });
  const queue = queueQ.data?.data ?? [];
  const activeId = selectedId || queue[0]?.id || "";

  const detailQ = useQuery({
    queryKey: ["submission-detail", activeId],
    queryFn: () => lmsService.getSubmission(activeId),
    enabled: Boolean(activeId)
  });

  const detail = detailQ.data?.data as
    | {
        id: string;
        status: string;
        submissionText?: string;
        learner: { fullName: string; email: string };
        assignment: {
          title: string;
          maxScore: number;
          rubric?: {
            title: string;
            criteria: Array<{ id: string; title: string; maxPoints: number; weight: number }>;
          } | null;
        };
        files: Array<{ id: string; fileName: string; downloadUrl: string }>;
        grades: Array<{ score: number; maxScore: number; percentage: number; passed: boolean }>;
      }
    | undefined;

  useEffect(() => {
    const criteria = detail?.assignment?.rubric?.criteria;
    if (criteria) {
      const init: Record<string, number> = {};
      for (const c of criteria) {
        init[c.id] = Math.round(c.maxPoints * 0.85);
      }
      setScores(init);
    }
  }, [detail?.id, detail?.assignment?.rubric?.criteria]);

  const gradeMut = useMutation({
    mutationFn: () => {
      const criteria = detail?.assignment?.rubric?.criteria ?? [];
      return lmsService.gradeSubmission(activeId, {
        ...(criteria.length > 0
          ? {
              criteriaScores: criteria.map((c) => ({
                criterionId: c.id,
                pointsAwarded: Number(scores[c.id] ?? 0)
              }))
            }
          : { directScore: Number(directScore) }),
        feedbackSummary: summary,
        strengths: strengths || undefined,
        improvements: improvements || undefined
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      const grade = (res.data as { grade: { percentage: number; passed: boolean } }).grade;
      setStatusMsg(`Submission graded: ${grade.percentage}% (${grade.passed ? "PASSED" : "BELOW PASSING"}).`);
      setSummary("");
      void queryClient.invalidateQueries({ queryKey: ["assessor-submissions"] });
      void queryClient.invalidateQueries({ queryKey: ["submission-detail", activeId] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : "Failed to save grade.")
  });

  return (
    <PortalShell
      title="Assessor Evaluation Queue"
      subtitle="Evaluate assigned learner submissions with weighted rubrics and structured feedback."
      allowedRoles={["ASSESSOR", "INSTRUCTOR", "ADMIN"]}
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

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckSquare className="h-4 w-4 text-primary" /> Assigned Submissions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {queue.length === 0 ? (
              <p className="text-sm text-muted-foreground">No submissions assigned.</p>
            ) : (
              queue.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                    item.id === activeId ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{item.assignment.title}</span>
                    <Badge variant={item.status === "GRADED" ? "success" : "warning"}>{item.status}</Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {item.learner.fullName} • {item.assignment.course.title}
                  </p>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <div className="lg:col-span-2">
          {!detail ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Select a submission from the queue to inspect and grade.
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>{detail.assignment.title}</CardTitle>
                    <CardDescription>
                      Learner: {detail.learner.fullName} ({detail.learner.email})
                    </CardDescription>
                  </div>
                  <Badge variant={detail.status === "GRADED" ? "success" : "secondary"}>{detail.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
                  <p className="text-xs font-medium text-muted-foreground mb-1">Learner Submission</p>
                  <p className="whitespace-pre-wrap">{detail.submissionText ?? "No text notes submitted."}</p>
                  {detail.files.map((f) => (
                    <a
                      key={f.id}
                      href={f.downloadUrl}
                      className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" /> {f.fileName} (Signed Download)
                    </a>
                  ))}
                </div>

                {detail.assignment.rubric ? (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold">Rubric Scoring ({detail.assignment.rubric.title})</p>
                    {detail.assignment.rubric.criteria.map((crit) => (
                      <div key={crit.id} className="grid items-center gap-3 rounded-lg border border-border p-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <p className="text-sm font-medium">{crit.title}</p>
                          <p className="text-xs text-muted-foreground">
                            Max {crit.maxPoints} pts • Weight {crit.weight}
                          </p>
                        </div>
                        <Input
                          type="number"
                          min={0}
                          max={crit.maxPoints}
                          aria-label={crit.title}
                          value={scores[crit.id] ?? 0}
                          onChange={(e) =>
                            setScores((prev) => ({ ...prev, [crit.id]: Number(e.target.value) }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="direct-score">Score (Max {detail.assignment.maxScore})</Label>
                    <Input
                      id="direct-score"
                      type="number"
                      min={0}
                      max={detail.assignment.maxScore}
                      value={directScore}
                      onChange={(e) => setDirectScore(Number(e.target.value))}
                    />
                  </div>
                )}

                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="fb-summary">Feedback Summary</Label>
                    <Textarea
                      id="fb-summary"
                      rows={3}
                      placeholder="Provide constructive evaluation summary..."
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="fb-strengths">Strengths</Label>
                      <Input id="fb-strengths" value={strengths} onChange={(e) => setStrengths(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="fb-improve">Improvements</Label>
                      <Input id="fb-improve" value={improvements} onChange={(e) => setImprovements(e.target.value)} />
                    </div>
                  </div>
                </div>

                <Button
                  onClick={() => gradeMut.mutate()}
                  disabled={!summary.trim() || gradeMut.isPending}
                >
                  <Send className="h-4 w-4" />
                  {gradeMut.isPending ? "Aggregating & Saving..." : "Submit Grade & Feedback"}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </PortalShell>
  );
}
