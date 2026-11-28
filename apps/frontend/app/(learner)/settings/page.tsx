"use client";

import React, { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { useAuth } from "@/features/authentication/auth-context";
import { apiClient } from "@/lib/api-client";

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const [fullName, setFullName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [bio, setBio] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setTimezone(user.timezone ?? "UTC");
      setBio(user.bio ?? "");
    }
  }, [user]);

  const updateMut = useMutation({
    mutationFn: () => apiClient.patch("/users/me", { fullName, timezone, bio }),
    onSuccess: async () => {
      await refreshUser();
      setSavedMsg("Profile settings saved.");
    }
  });

  return (
    <PortalShell title="Profile & Settings" subtitle="Manage your display name, timezone, and account details.">
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Personal Information</CardTitle>
          <CardDescription>Email: {user?.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {savedMsg ? (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {savedMsg}
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="full-name">Full Name</Label>
            <Input id="full-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="timezone">Timezone</Label>
            <Input id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bio">Bio</Label>
            <Textarea id="bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} />
          </div>
          <Button onClick={() => updateMut.mutate()} disabled={updateMut.isPending}>
            {updateMut.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </CardContent>
      </Card>
    </PortalShell>
  );
}
