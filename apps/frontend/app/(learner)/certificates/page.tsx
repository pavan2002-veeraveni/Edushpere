"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Award, ExternalLink, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalShell } from "@/components/ui/portal-shell";
import { useAuth } from "@/features/authentication/auth-context";
import { lmsService } from "@/services/lms.service";

export default function CertificatesPage() {
  const { user } = useAuth();
  const [previewCert, setPreviewCert] = useState<Record<string, unknown> | null>(null);
  const certsQ = useQuery({ queryKey: ["my-certificates"], queryFn: lmsService.myCertificates });
  const certs = certsQ.data?.data ?? [];

  const handlePrint = (cert: Record<string, unknown>) => {
    setPreviewCert(cert);
    if (typeof window !== "undefined") {
      setTimeout(() => window.print(), 100);
    }
  };

  return (
    <PortalShell title="My Certificates" subtitle="Verified academic credentials earned through EduSphere.">
      {previewCert ? (
        <Card className="mb-6 border-2 border-primary/40 bg-card p-6 print:border-black print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                EduSphere Verified Academic Credential
              </p>
              <h2 className="mt-1 text-2xl font-bold text-foreground">
                {String((previewCert.course as { title?: string } | undefined)?.title ?? "")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Awarded to <span className="font-semibold text-foreground">{user?.fullName ?? "Learner"}</span>
              </p>
            </div>
            <Badge variant="success">{String(previewCert.honorsTier)}</Badge>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>Final Score: {String(previewCert.finalScorePct)}%</span>
            <span>Verification Code: {String(previewCert.verificationCode)}</span>
            <span>Issued: {new Date(String(previewCert.issuedAt)).toLocaleDateString()}</span>
            <Button size="sm" variant="outline" className="print:hidden" onClick={() => setPreviewCert(null)}>
              Close Preview
            </Button>
          </div>
        </Card>
      ) : null}

      {certsQ.isLoading ? (
        <div className="h-44 animate-pulse rounded-xl border border-border bg-card" />
      ) : certs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Complete all required lessons, assessments, and assignments in a course to earn a verified certificate.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {certs.map((cert) => {
            const course = cert.course as { title: string; level: string };
            return (
              <Card key={String(cert.id)} className="border-primary/20">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <Award className="h-7 w-7 text-amber-500" />
                    <Badge variant="success">{String(cert.honorsTier)}</Badge>
                  </div>
                  <CardTitle className="pt-2">{course.title}</CardTitle>
                  <CardDescription>
                    Final Score: {String(cert.finalScorePct)}% • Code:{" "}
                    <span className="font-mono">{String(cert.verificationCode)}</span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    Issued {new Date(String(cert.issuedAt)).toLocaleDateString()}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => handlePrint(cert)}>
                      <Printer className="h-3.5 w-3.5" /> Print / PDF
                    </Button>
                    <Link href={`/verify/${encodeURIComponent(String(cert.verificationCode))}`}>
                      <Button size="sm" variant="outline">
                        Verify Publicly <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </PortalShell>
  );
}
