"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Clock, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { useDebounce } from "@/hooks/use-debounce";
import { formatCurrency } from "@/lib/utils";
import { lmsService } from "@/services/lms.service";

export default function CourseCatalogPage() {
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("");
  const [category, setCategory] = useState("");
  const debouncedSearch = useDebounce(search, 250);

  const categoriesQ = useQuery({ queryKey: ["categories"], queryFn: lmsService.getCategories });
  const coursesQ = useQuery({
    queryKey: ["catalog-courses", debouncedSearch, level, category],
    queryFn: () =>
      lmsService.listCourses({
        search: debouncedSearch || undefined,
        level: level || undefined,
        category: category || undefined
      })
  });

  const courses = coursesQ.data?.data ?? [];
  const categories = categoriesQ.data?.data ?? [];

  return (
    <PortalShell title="Course Catalog" subtitle="Search published programs and enroll with prerequisite verification.">
      <div className="mb-6 grid gap-3 md:grid-cols-4">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Search courses"
            className="pl-9"
            placeholder="Search courses by title or topic..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by level"
          className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        >
          <option value="">All Levels</option>
          <option value="BEGINNER">Beginner</option>
          <option value="INTERMEDIATE">Intermediate</option>
          <option value="ADVANCED">Advanced</option>
        </select>
        <select
          aria-label="Filter by category"
          className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All Categories</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.slug}>
              {cat.name}
            </option>
          ))}
        </select>
      </div>

      {coursesQ.isLoading ? (
        <div className="grid gap-5 md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-xl border border-border bg-card" />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            No published courses matched your search criteria.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <Card key={course.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Badge variant="secondary">{course.level}</Badge>
                  <span className="text-sm font-semibold text-primary">
                    {formatCurrency(course.priceCents, course.currency)}
                  </span>
                </div>
                <CardTitle>{course.title}</CardTitle>
                <CardDescription className="line-clamp-3">{course.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> {course.estimatedHours} hrs
                  </span>
                  <span>{course._count?.enrollments ?? 0} learners</span>
                </div>
                <Link href={`/courses/${course.id}`} className="block">
                  <Button className="w-full" variant="outline">View Details & Syllabus</Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </PortalShell>
  );
}
