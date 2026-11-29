"use client";

import { KeyRound, ShieldCheck, UserRound } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { RoleGate } from "@/components/shell/role-gate";
import { ChangePasswordForm } from "@/components/shell/change-password";
import { portalPlacement } from "@/lib/domain/portal";
import { studentStatusLabel } from "@/lib/domain/labels";

function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-GB");
}

export default function AccountPage() {
  return (
    <RoleGate roles={["student"]} title="Account settings are part of the student portal">
      <StudentAccount />
    </RoleGate>
  );
}

function StudentAccount() {
  const { state, actor, loading } = useApp();
  if (loading || !state) return <Skeleton className="h-64" />;

  const placement = portalPlacement(state, actor.userId);
  const account = state.studentAccount;

  return (
    <div>
      <PageHeader title="Account settings" description="Your portal sign-in and student record" />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="size-4" /> Student record
            </CardTitle>
            <CardDescription>Maintained by your school office</CardDescription>
          </CardHeader>
          <CardContent>
            {!placement ? (
              <EmptyState
                title="No student record linked"
                hint="Your sign-in is not connected to a student record yet. Ask the school office to link it."
              />
            ) : (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Full name</dt>
                  <dd className="font-medium">
                    {placement.student.firstName} {placement.student.lastName}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Admission number</dt>
                  <dd className="font-medium">{placement.student.admissionNumber}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">School</dt>
                  <dd className="font-medium">{state.school.name}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Class and stream</dt>
                  <dd className="font-medium">
                    {placement.schoolClass?.name ?? "—"}
                    {placement.stream ? ` · ${placement.stream.name}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Academic year</dt>
                  <dd className="font-medium">{placement.year?.name ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Student status</dt>
                  <dd>
                    <Badge variant={placement.student.status === "active" ? "default" : "secondary"}>
                      {studentStatusLabel(placement.student.status)}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Guardian contact</dt>
                  <dd className="font-medium">{state.guardians[0]?.phone ?? "Ask the school office"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Registered</dt>
                  <dd className="font-medium">{formatDate(placement.student.createdAt)}</dd>
                </div>
              </dl>
            )}
            <p className="mt-4 text-xs text-muted-foreground">
              Your class, stream and admission number can only be changed by the school. If something is wrong, contact the
              office — you cannot move yourself to another class.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4" /> Sign-in
            </CardTitle>
            <CardDescription>Who can sign in with this account</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <div>
              <p className="text-muted-foreground">Username</p>
              <p className="font-medium">{account?.username ?? "—"}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Account status</p>
              <Badge variant={account?.status === "suspended" ? "destructive" : "default"}>
                {account?.status === "suspended" ? "Suspended" : "Active"}
              </Badge>
            </div>
            <div>
              <p className="text-muted-foreground">Account created</p>
              <p className="font-medium">{formatDate(account?.createdAt)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Last sign-in</p>
              <p className="font-medium">{formatDate(account?.lastLoginAt)}</p>
            </div>
            <p className="rounded-lg bg-muted p-2.5 text-xs text-muted-foreground">
              Never share your password. The school will never ask you for it, and an office reset always issues a temporary
              password you must change at sign-in.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4" /> Change password
          </CardTitle>
          <CardDescription>Use at least 10 characters; you will stay signed in on this device.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
    </div>
  );
}
