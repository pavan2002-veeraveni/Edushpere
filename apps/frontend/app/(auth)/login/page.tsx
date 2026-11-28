"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useAuth, getDefaultPortalPath } from "@/features/authentication/auth-context";
import { ApiError } from "@/lib/api-client";
import { loginFormSchema, LoginFormValues } from "@/validators/schemas";

const DEMO_ACCOUNTS = [
  { label: "Learner", email: "learner@edusphere.local" },
  { label: "Instructor", email: "instructor@edusphere.local" },
  { label: "Course Author", email: "author@edusphere.local" },
  { label: "Assessor", email: "assessor@edusphere.local" },
  { label: "Admin", email: "admin@edusphere.local" }
];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: "", password: "" }
  });

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      const user = await login(values.email, values.password);
      router.push(getDefaultPortalPath(user.roles));
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Unable to sign in.");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-center gap-2 font-bold text-xl">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BookOpen className="h-5 w-5" />
          </div>
          <span>EduSphere</span>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Sign in to EduSphere</CardTitle>
            <CardDescription>Access your role-based learning, authoring, grading, or admin workspace.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {serverError ? (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {serverError}
              </div>
            ) : null}

            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" placeholder="you@edusphere.local" {...form.register("email")} />
                {form.formState.errors.email ? (
                  <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" placeholder="••••••••" {...form.register("password")} />
                {form.formState.errors.password ? (
                  <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
                ) : null}
              </div>

              <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Signing in..." : "Sign in"}
              </Button>
            </form>

            <div className="border-t border-border pt-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                Quick-fill seeded demo credentials (authenticates via API):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_ACCOUNTS.map((acc) => (
                  <Button
                    key={acc.email}
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      form.setValue("email", acc.email);
                      form.setValue("password", "EduSphere@2026");
                    }}
                  >
                    {acc.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <Link href="/register" className="text-primary hover:underline">
                Create learner account
              </Link>
              <Link href="/forgot-password" className="text-primary hover:underline">
                Forgot password?
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
