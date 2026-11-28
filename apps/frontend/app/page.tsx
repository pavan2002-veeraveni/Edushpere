"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Award, BookOpen, CheckCircle2, Lock, Search, Shield } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { lmsService } from "@/services/lms.service";
import { useAuth, getDefaultPortalPath } from "@/features/authentication/auth-context";

export default function HomePage() {
  const router = useRouter();
  const { user } = useAuth();
  const [verifyCode, setVerifyCode] = useState("EDU-2026-DEMO000001");

  const { data: coursesResp, isLoading } = useQuery({
    queryKey: ["public-courses"],
    queryFn: () => lmsService.listCourses()
  });

  const courses = coursesResp?.data ?? [];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BookOpen className="h-5 w-5" />
            </div>
            <span>EduSphere</span>
          </Link>

          <div className="flex items-center gap-3">
            <Link href="/catalog">
              <Button variant="ghost">Catalog</Button>
            </Link>
            <Link href="/verify/EDU-2026-DEMO000001">
              <Button variant="ghost">Verify Certificate</Button>
            </Link>
            {user ? (
              <Link href={getDefaultPortalPath(user.roles)}>
                <Button>Open Portal</Button>
              </Link>
            ) : (
              <>
                <Link href="/login">
                  <Button variant="outline">Sign in</Button>
                </Link>
                <Link href="/register">
                  <Button>Get Started</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-6 py-14">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-7">
            <Badge>Enterprise LMS & Assessment Platform</Badge>
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
              Structured Learning, Verified Mastery, Auditable Outcomes.
            </h1>
            <p className="max-w-2xl text-base text-muted-foreground">
              EduSphere unifies course authoring, sequential learning progression, deterministic FastAPI
              assessment grading, rubric-based evaluation, and cryptographically verifiable certificates.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link href="/catalog">
                <Button size="lg">
                  Explore Courses <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/login">
                <Button size="lg" variant="outline">
                  Sign in to Portals
                </Button>
              </Link>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-4 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Lock className="h-4 w-4 text-primary" /> Server-enforced RBAC
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-primary" /> Deterministic grading
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Shield className="h-4 w-4 text-primary" /> Verifiable credentials
              </div>
            </div>
          </div>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Award className="h-5 w-5 text-primary" />
                Verify an EduSphere Certificate
              </CardTitle>
              <CardDescription>
                Validate authenticity using a certificate verification code.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (verifyCode.trim()) {
                    router.push(`/verify/${encodeURIComponent(verifyCode.trim())}`);
                  }
                }}
                className="flex gap-2"
              >
                <Input
                  aria-label="Certificate verification code"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="EDU-2026-..."
                />
                <Button type="submit">
                  <Search className="h-4 w-4" /> Verify
                </Button>
              </form>
              <p className="text-xs text-muted-foreground">
                Try the seeded verification code: <code className="font-mono">EDU-2026-DEMO000001</code>
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 pb-16">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold">Published Courses</h2>
            <p className="text-sm text-muted-foreground">Live catalog fetched from PostgreSQL via Express API</p>
          </div>
          <Link href="/catalog">
            <Button variant="outline" size="sm">View All</Button>
          </Link>
        </div>

        {isLoading ? (
          <div className="grid gap-5 md:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-52 animate-pulse rounded-xl border border-border bg-card" />
            ))}
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            {courses.slice(0, 6).map((course) => (
              <Card key={course.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="mb-2 flex items-center justify-between">
                    <Badge variant="secondary">{course.level}</Badge>
                    <span className="text-sm font-semibold text-primary">
                      {formatCurrency(course.priceCents, course.currency)}
                    </span>
                  </div>
                  <CardTitle>{course.title}</CardTitle>
                  <CardDescription className="line-clamp-2">{course.subtitle ?? course.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between pt-2">
                  <span className="text-xs text-muted-foreground">
                    {course.estimatedHours} hrs • {course._count?.topics ?? 0} modules
                  </span>
                  <Link href={`/courses/${course.id}`}>
                    <Button size="sm" variant="outline">Inspect Course</Button>
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
