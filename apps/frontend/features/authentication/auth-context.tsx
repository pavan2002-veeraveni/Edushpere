"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiClient, setSessionTokens } from "@/lib/api-client";
import { AuthUser, RoleName } from "@/types/api";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (fullName: string, email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  hasRole: (...roles: RoleName[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiClient.get<AuthUser>("/users/me");
      setUser(res.data);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiClient.post<{
      user: AuthUser;
      accessToken: string;
      refreshToken: string;
    }>("/auth/login", { email, password });
    setSessionTokens(res.data.accessToken, res.data.refreshToken);
    const me = await apiClient.get<AuthUser>("/users/me");
    setUser(me.data);
    return me.data;
  }, []);

  const register = useCallback(async (fullName: string, email: string, password: string) => {
    const res = await apiClient.post<{
      user: AuthUser;
      accessToken: string;
      refreshToken: string;
    }>("/auth/register", { fullName, email, password });
    setSessionTokens(res.data.accessToken, res.data.refreshToken);
    const me = await apiClient.get<AuthUser>("/users/me");
    setUser(me.data);
    return me.data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiClient.post("/auth/logout", {});
    } finally {
      setSessionTokens(null, null);
      setUser(null);
    }
  }, []);

  const hasRole = useCallback(
    (...roles: RoleName[]) => Boolean(user?.roles.some((r) => roles.includes(r))),
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, login, register, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function getDefaultPortalPath(roles: RoleName[]): string {
  if (roles.includes("ADMIN")) return "/admin";
  if (roles.includes("ASSESSOR")) return "/assessor";
  if (roles.includes("COURSE_AUTHOR")) return "/author";
  if (roles.includes("INSTRUCTOR")) return "/instructor";
  return "/dashboard";
}
