"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  BarChart3,
  BookOpen,
  CheckSquare,
  Compass,
  FileEdit,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/features/authentication/auth-context";
import { cn } from "@/lib/utils";
import { RoleName } from "@/types/api";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: RoleName[];
}

const NAV_ITEMS: NavItem[] = [
  { label: "Learner Home", href: "/dashboard", icon: LayoutDashboard },
  { label: "Course Catalog", href: "/catalog", icon: Compass },
  { label: "Certificates", href: "/certificates", icon: Award },
  { label: "Settings", href: "/settings", icon: Settings },
  { label: "Instructor Hub", href: "/instructor", icon: BarChart3, roles: ["INSTRUCTOR", "ADMIN"] },
  { label: "Course Authoring", href: "/author", icon: FileEdit, roles: ["COURSE_AUTHOR", "INSTRUCTOR", "ADMIN"] },
  { label: "Assessor Queue", href: "/assessor", icon: CheckSquare, roles: ["ASSESSOR", "INSTRUCTOR", "ADMIN"] },
  { label: "Admin Console", href: "/admin", icon: ShieldCheck, roles: ["ADMIN"] }
];

export function PortalShell({
  title,
  subtitle,
  allowedRoles,
  children
}: {
  title: string;
  subtitle?: string;
  allowedRoles?: RoleName[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout, hasRole } = useAuth();

  React.useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <GraduationCap className="h-5 w-5 animate-pulse text-primary" />
          <span>Loading EduSphere workspace...</span>
        </div>
      </div>
    );
  }

  if (!user) return null;

  if (allowedRoles && !hasRole(...allowedRoles)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <ShieldCheck className="h-10 w-10 text-destructive" />
        <h1 className="text-xl font-semibold">Access Restricted</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Your account ({user.roles.join(", ")}) does not hold the required role ({allowedRoles.join(" or ")}) for this portal.
        </p>
        <Link href="/dashboard">
          <Button>Return to Learner Dashboard</Button>
        </Link>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || hasRole(...item.roles));

  return (
    <div className="min-h-screen bg-background">
      <div className="flex flex-col md:flex-row">
        <aside className="w-full border-b border-border bg-card md:min-h-screen md:w-64 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <BookOpen className="h-4 w-4" />
              </div>
              <span>EduSphere</span>
            </Link>
            <Badge variant="secondary">{user.roles[0]}</Badge>
          </div>

          <nav aria-label="Portal Navigation" className="flex flex-row gap-1 overflow-x-auto p-3 md:flex-col">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden border-t border-border p-4 md:block">
            <p className="truncate text-sm font-medium text-foreground">{user.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3 w-full justify-start"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </div>
        </aside>

        <main className="flex-1 p-5 md:p-8">
          <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
              {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
            </div>
            <div className="flex items-center gap-2 md:hidden">
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await logout();
                  router.push("/login");
                }}
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </Button>
            </div>
          </header>
          {children}
        </main>
      </div>
    </div>
  );
}
