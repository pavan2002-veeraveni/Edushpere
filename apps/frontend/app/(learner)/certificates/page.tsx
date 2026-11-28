"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Award, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalShell } from "@/components/ui/portal-shell";
import { lmsService } from "@/services/lms.service";

export default function CertificatesPage() {
  const certsQ = useQuery({ queryKey: ["my-certificates"], queryFn: lmsService.myCertificates });
  const certs = certsQ.data?.data ?? [];

  return (
    <PortalShell title="My Certificates" subtitle="Verified academic credentials earned through EduSphere.">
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
                <CardContent className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    Issued {new Date(String(cert.issuedAt)).toLocaleDateString()}
                  </span>
                  <Link href={`/verify/${encodeURIComponent(String(cert.verificationCode))}`}>
                    <Button size="sm" variant="outline">
                      Verify Publicly <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </PortalShell>
  );
}
