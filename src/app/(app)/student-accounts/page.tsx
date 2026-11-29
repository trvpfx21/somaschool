"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, LockKeyhole, Search, ShieldCheck, UserPlus, UserRoundX } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import type { Student } from "@/lib/domain/types";
import { entityLabel, mutationLabel, studentStatusLabel } from "@/lib/domain/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/components/shell/form-select";
import { EmptyState, PageHeader, StatCard } from "@/components/shell/page-header";
import { RoleGate } from "@/components/shell/role-gate";

type ActionMode = "create" | "suspend" | "reset";

export default function StudentAccountsPage() {
  return (
    <RoleGate roles={["owner", "dos", "headteacher"]} title="Only academic leadership can manage student accounts">
      <StudentAccountsScreen />
    </RoleGate>
  );
}

function StudentAccountsScreen() {
  const { state, loading, refresh } = useApp();
  const [search, setSearch] = useState("");
  const [classId, setClassId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [action, setAction] = useState<{ mode: ActionMode; student: Student } | null>(null);
  const [issued, setIssued] = useState<{ username: string; password: string; student: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = useMemo(() => {
    if (!state) return [];
    const query = search.trim().toLowerCase();
    return state.students
      .filter((student) => {
        const membership = state.memberships.find(
          (item) => item.userId === student.userId && item.role === "student",
        );
        const suspended = Boolean(membership?.suspended);
        if (statusFilter === "active" && (!student.userId || suspended)) return false;
        if (statusFilter === "suspended" && !suspended) return false;
        if (statusFilter === "none" && student.userId) return false;
        if (classId) {
          const enrollment =
            state.enrollments.find((item) => item.id === student.currentEnrollmentId) ??
            state.enrollments.find((item) => item.studentId === student.id && item.isCurrent);
          if (enrollment?.classId !== classId) return false;
        }
        if (!query) return true;
        const user = state.users.find((item) => item.id === student.userId);
        return [student.firstName, student.lastName, student.admissionNumber, user?.username ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => `${a.lastName}${a.firstName}`.localeCompare(`${b.lastName}${b.firstName}`));
  }, [state, search, classId, statusFilter]);

  if (loading || !state) return <Skeleton className="h-64" />;

  const withAccount = state.students.filter((item) => item.userId).length;
  const firstWithoutAccount = state.students.find((item) => !item.userId);
  const suspended = state.students.filter((item) => {
    const membership = state.memberships.find((entry) => entry.userId === item.userId && entry.role === "student");
    return Boolean(membership?.suspended);
  }).length;

  const reactivate = async (student: Student) => {
    setBusyId(student.id);
    try {
      const response = await fetch("/api/student-accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reactivate", studentId: student.id }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? "Could not reactivate the account.");
        return;
      }
      toast.success("Account reactivated. The student can sign in again.");
      await refresh();
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Student accounts"
        description="Issue, suspend and reset portal logins. Students never choose their own class or see anyone else's records."
      >
        <Button
          size="sm"
          disabled={!firstWithoutAccount}
          onClick={() => firstWithoutAccount && setAction({ mode: "create", student: firstWithoutAccount })}
        >
          <UserPlus /> Create account
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Students" value={state.students.length} hint="Permanent student records" />
        <StatCard label="Portal accounts" value={withAccount} tone="info" hint="Linked sign-ins" />
        <StatCard label="Suspended" value={suspended} tone={suspended ? "warning" : "neutral"} hint="Records kept, sign-in blocked" />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Find a student</CardTitle>
          <CardDescription>By name, admission number or username</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search students"
              className="pl-9"
              aria-label="Search students"
            />
          </div>
          <FormSelect
            value={classId}
            onValueChange={(next) => setClassId(next)}
            options={state.classes.map((item) => ({ value: item.id, label: item.name }))}
            placeholder="All classes"
          />
          <FormSelect
            value={statusFilter}
            onValueChange={(next) => setStatusFilter(next)}
            options={[
              { value: "active", label: "Account active" },
              { value: "suspended", label: "Suspended" },
              { value: "none", label: "No account yet" },
            ]}
            placeholder="Any account status"
          />
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{rows.length} student(s)</CardTitle>
          <CardDescription>Temporary passwords are shown once, then stored only as a hash.</CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <EmptyState title="No students match" hint="Try another class or clear the search." />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Username</TableHead>
                    <TableHead>Account</TableHead>
                    <TableHead className="hidden lg:table-cell">Last sign-in</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((student) => {
                    const user = state.users.find((item) => item.id === student.userId);
                    const membership = state.memberships.find(
                      (item) => item.userId === student.userId && item.role === "student",
                    );
                    const isSuspended = Boolean(membership?.suspended);
                    const enrollment =
                      state.enrollments.find((item) => item.id === student.currentEnrollmentId) ??
                      state.enrollments.find((item) => item.studentId === student.id && item.isCurrent);
                    const schoolClass = state.classes.find((item) => item.id === enrollment?.classId);
                    return (
                      <TableRow key={student.id}>
                        <TableCell>
                          <p className="font-medium">
                            {student.firstName} {student.lastName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {student.admissionNumber} · {studentStatusLabel(student.status)}
                          </p>
                        </TableCell>
                        <TableCell className="text-sm">{schoolClass?.name ?? "Not placed"}</TableCell>
                        <TableCell className="font-mono text-xs">{user?.username ?? "—"}</TableCell>
                        <TableCell>
                          {!student.userId ? (
                            <Badge variant="outline">No account</Badge>
                          ) : isSuspended ? (
                            <Badge variant="destructive">Suspended</Badge>
                          ) : (
                            <Badge>Active</Badge>
                          )}
                          {user?.mustChangePassword ? (
                            <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">must change password</span>
                          ) : null}
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                          {user?.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("en-GB") : "Never"}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {!student.userId ? (
                              <Button size="sm" onClick={() => setAction({ mode: "create", student })} disabled={busyId === student.id}>
                                <KeyRound /> Create
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setAction({ mode: "reset", student })}
                                >
                                  Reset password
                                </Button>
                                {isSuspended ? (
                                  <Button size="sm" disabled={busyId === student.id} onClick={() => void reactivate(student)}>
                                    {busyId === student.id ? <Loader2 className="size-4 animate-spin" /> : null} Reactivate
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setAction({ mode: "suspend", student })}
                                  >
                                    <UserRoundX /> Suspend
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ActivityCard />

      <AccountActionDialog
        action={action}
        onOpenChange={(open) => !open && setAction(null)}
        onIssued={(payload) => {
          setIssued(payload);
          setAction(null);
        }}
        onDone={() => void refresh()}
      />

      <Dialog open={Boolean(issued)} onOpenChange={(open) => !open && setIssued(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4" /> Temporary password
            </DialogTitle>
            <DialogDescription>
              Give this to {issued?.student} now — it is shown only once. They must change it at first sign-in.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 rounded-lg border bg-muted p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Username</span>
              <span className="font-mono font-medium">{issued?.username}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Temporary password</span>
              <span className="font-mono font-medium">{issued?.password}</span>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                if (issued) void navigator.clipboard?.writeText(`Username: ${issued.username}\nPassword: ${issued.password}`);
                toast.success("Copied.");
              }}
            >
              <LockKeyhole /> Copy
            </Button>
            <Button onClick={() => setIssued(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActivityCard() {
  const { state } = useApp();
  if (!state) return null;
  const entries = state.auditLogs
    .filter((item) => item.action.startsWith("student.account."))
    .slice(-12)
    .reverse();
  if (entries.length === 0) return null;
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>Recent account activity</CardTitle>
        <CardDescription>Who changed which account, and why</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2">
          {entries.map((item) => (
            <li key={item.id} className="rounded-lg border p-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{mutationLabel(item.action)}</Badge>
                <span className="font-medium">{entityLabel(state, item.entityType, item.entityId)}</span>
                <span className="text-muted-foreground">{new Date(item.createdAt).toLocaleString("en-GB")}</span>
              </div>
              {item.reason ? <p className="mt-1 text-sm text-muted-foreground">{item.reason}</p> : null}
              <p className="mt-0.5 text-xs text-muted-foreground">
                By {state.users.find((user) => user.id === item.actorUserId)?.fullName ?? "an administrator"}
              </p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function AccountActionDialog({
  action,
  onOpenChange,
  onIssued,
  onDone,
}: {
  action: { mode: ActionMode; student: Student } | null;
  onOpenChange: (open: boolean) => void;
  onIssued: (payload: { username: string; password: string; student: string }) => void;
  onDone: () => void;
}) {
  const { state } = useApp();
  const [username, setUsername] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const student = action?.student;
  const suggestion = student ? student.admissionNumber.toLowerCase().replace(/\s+/g, ".") : "";
  if (!action || !student || !state) return null;

  const label = `${student.firstName} ${student.lastName}`;

  const submit = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/student-accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: action.mode === "reset" ? "reset" : action.mode,
          studentId: student.id,
          username: action.mode === "create" ? username || suggestion : undefined,
          reason: action.mode === "suspend" ? reason : undefined,
        }),
      });
      const data = (await response.json()) as { error?: string; temporaryPassword?: string | null };
      if (!response.ok) {
        toast.error(data.error ?? "The change was rejected.");
        return;
      }
      if (data.temporaryPassword) {
        onIssued({ username: username || suggestion, password: data.temporaryPassword, student: label });
      } else {
        toast.success(action.mode === "suspend" ? "Account suspended." : "Account reactivated.");
        onOpenChange(false);
      }
      setUsername("");
      setReason("");
      onDone();
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {action.mode === "create" ? "Create portal account" : action.mode === "reset" ? "Reset password" : "Suspend account"}
          </DialogTitle>
          <DialogDescription>
            {action.mode === "create"
              ? `${label} will sign in with a username and a temporary password.`
              : action.mode === "reset"
                ? `${label} receives a new temporary password and must change it at sign-in.`
                : `${label} will not be able to sign in. Their records, results and history are kept.`}
          </DialogDescription>
        </DialogHeader>

        {action.mode === "create" ? (
          <div className="grid gap-1.5">
            <Label htmlFor="acc-username">Username</Label>
            <Input
              id="acc-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder={suggestion}
            />
            <p className="text-xs text-muted-foreground">Admission numbers are unique, so they make a good username.</p>
          </div>
        ) : null}

        {action.mode === "suspend" ? (
          <div className="grid gap-1.5">
            <Label htmlFor="acc-reason">Reason (required)</Label>
            <Textarea
              id="acc-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              placeholder="e.g. Left the school pending transfer; family requested a pause."
            />
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {action.mode === "create" ? "Create account" : action.mode === "reset" ? "Reset password" : "Suspend"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
