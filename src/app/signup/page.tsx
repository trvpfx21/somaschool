"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { GraduationCap, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    schoolName: "",
    shortName: "",
    fullName: "",
    email: "",
    password: "",
    confirm: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (form.password !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Registration failed.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground">
          <GraduationCap className="size-6" />
        </span>
        <div>
          <h1 className="text-xl font-semibold">Register your school</h1>
          <p className="text-sm text-muted-foreground">You become the school owner and administrator.</p>
        </div>
      </div>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>School onboarding</CardTitle>
          <CardDescription>Details can be changed later in School settings.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="grid gap-2">
              <Label htmlFor="schoolName">School name</Label>
              <Input id="schoolName" required value={form.schoolName} onChange={update("schoolName")} placeholder="Nakawa Primary School" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="shortName">Short name</Label>
              <Input id="shortName" maxLength={6} value={form.shortName} onChange={update("shortName")} placeholder="NPS" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="fullName">Your full name</Label>
              <Input id="fullName" required value={form.fullName} onChange={update("fullName")} placeholder="Jane Doe" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={form.email} onChange={update("email")} placeholder="owner@school.ac.ug" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password (at least 10 characters)</Label>
              <Input id="password" type="password" required minLength={10} value={form.password} onChange={update("password")} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="confirm">Confirm password</Label>
              <Input id="confirm" type="password" required minLength={10} value={form.confirm} onChange={update("confirm")} />
            </div>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Create school
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Already registered?{" "}
            <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
