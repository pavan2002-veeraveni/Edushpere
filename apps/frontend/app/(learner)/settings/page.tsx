"use client";

import React, { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { PortalShell } from "@/components/ui/portal-shell";
import { useAuth } from "@/features/authentication/auth-context";
import { ApiError } from "@/lib/api-client";
import { lmsService } from "@/services/lms.service";

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const [fullName, setFullName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [bio, setBio] = useState("");
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [inAppEnabled, setInAppEnabled] = useState(true);
  const [calendarEnabled, setCalendarEnabled] = useState(true);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setTimezone(user.timezone ?? "UTC");
      setBio(user.bio ?? "");
      if (user.notificationPreferences) {
        setEmailEnabled(user.notificationPreferences.emailEnabled);
        setInAppEnabled(user.notificationPreferences.inAppEnabled);
        setCalendarEnabled(user.notificationPreferences.calendarEnabled);
      }
    }
  }, [user]);

  const updateMut = useMutation({
    mutationFn: () =>
      lmsService.updateProfile({
        fullName,
        timezone,
        bio,
        emailEnabled,
        inAppEnabled,
        calendarEnabled
      }),
    onSuccess: async () => {
      await refreshUser();
      setErrMsg(null);
      setSavedMsg("Profile and notification preferences saved.");
    },
    onError: (err) => setErrMsg(err instanceof ApiError ? err.message : "Failed to save settings.")
  });

  return (
    <PortalShell title="Profile & Settings" subtitle="Manage your display name, timezone, and notification preferences.">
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
          {errMsg ? (
            <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {errMsg}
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

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-semibold text-foreground">Notification Delivery Preferences</p>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={emailEnabled}
                onChange={(e) => setEmailEnabled(e.target.checked)}
              />
              Email notifications (sandbox receipts, grades & certificates)
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={inAppEnabled}
                onChange={(e) => setInAppEnabled(e.target.checked)}
              />
              In-app activity notifications
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={calendarEnabled}
                onChange={(e) => setCalendarEnabled(e.target.checked)}
              />
              Calendar & assignment deadline ICS digests
            </label>
          </div>

          <Button onClick={() => updateMut.mutate()} disabled={updateMut.isPending}>
            {updateMut.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </CardContent>
      </Card>
    </PortalShell>
  );
}
