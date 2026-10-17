"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeMyEmailAction } from "@/lib/actions/profile-actions";

const EMPTY = { newEmail: "", currentPassword: "" };

export function ChangeEmailForm() {
  const router = useRouter();
  const [values, setValues] = useState(EMPTY);
  const [isPending, startTransition] = useTransition();

  function set(field: keyof typeof EMPTY) {
    return (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [field]: e.target.value }));
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await changeMyEmailAction(values);
      if (result.ok) {
        toast.success("Email updated. Use the new address the next time you sign in.");
        setValues(EMPTY);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="max-w-sm space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="newEmail">New email</Label>
        <Input
          id="newEmail"
          type="email"
          autoComplete="email"
          value={values.newEmail}
          onChange={set("newEmail")}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="emailCurrentPassword">Current password</Label>
        <Input
          id="emailCurrentPassword"
          type="password"
          autoComplete="current-password"
          value={values.currentPassword}
          onChange={set("currentPassword")}
          required
        />
        <p className="text-xs text-muted-foreground">Confirm it&apos;s you before changing your sign-in email.</p>
      </div>
      <Button type="submit" disabled={isPending || !values.newEmail.trim() || !values.currentPassword}>
        {isPending ? "Saving..." : "Change email"}
      </Button>
    </form>
  );
}
