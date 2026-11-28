"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Award, CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { lmsService } from "@/services/lms.service";

export default function VerifyCertificatePage() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(params.code);

  const { data, isLoading, error } = useQuery({
    queryKey: ["verify-certificate", code],
    queryFn: () => lmsService.verifyCertificate(code)
  });

  const cert = data?.data;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
      <Card className="w-full max-w-lg">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Award className="h-6 w-6" />
          </div>
          <CardTitle>Certificate Verification</CardTitle>
          <CardDescription>Verification Code: {code}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          {isLoading ? <p className="text-sm text-muted-foreground">Verifying authenticity...</p> : null}

          {error ? (
            <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4">
              <XCircle className="mx-auto h-8 w-8 text-destructive" />
              <p className="font-medium text-destructive">Certificate Invalid or Revoked</p>
              <p className="text-xs text-muted-foreground">
                No active EduSphere credential matched code {code}.
              </p>
            </div>
          ) : null}

          {cert ? (
            <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-5 text-left">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-800">
                  <CheckCircle2 className="h-5 w-5" /> Authentic Credential
                </span>
                <Badge variant="success">{String(cert.honorsTier)}</Badge>
              </div>
              <div className="space-y-1 text-sm">
                <p>
                  <span className="text-muted-foreground">Recipient:</span>{" "}
                  <strong>{String(cert.recipientName)}</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">Course:</span>{" "}
                  <strong>{String(cert.courseTitle)}</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">Final Score:</span>{" "}
                  <strong>{String(cert.finalScorePct)}%</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">Issued On:</span>{" "}
                  {new Date(String(cert.issuedAt)).toLocaleDateString()}
                </p>
              </div>
            </div>
          ) : null}

          <Link href="/">
            <Button variant="outline" className="mt-2">Return Home</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
