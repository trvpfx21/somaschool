"use client";

import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  ClipboardList,
  Users,
  Wallet,
} from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { dashboardMetrics, financeSummary } from "@/lib/domain/reporting";
import { ROLE_LABELS, canConfigureFees, canManageStaff, canRegisterStudents } from "@/lib/domain/permissions";
import { formatUgx } from "@/lib/domain/finance";
import { kampalaDate } from "@/lib/domain/ids";
import { PageHeader, StatCard, EmptyState } from "@/components/shell/page-header";
import { UgandaInsights } from "@/components/shell/uganda-insights";
import { LinkButton } from "@/components/shell/link-button";
import { StudentPortal } from "@/components/portal/student-portal";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardPage() {
  const { state, actor, loading, sync } = useApp();

  if (loading || !state) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-9 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  // A student never sees the staff dashboard; their home screen is the portal.
  if (actor.role === "student") return <StudentPortal />;

  const metrics = dashboardMetrics(state, actor);
  const finance = financeSummary(state);
  const roleLabel = ROLE_LABELS[actor.role];
  const quickActions: { href: string; label: string; icon: typeof Users }[] = [];
  if (canRegisterStudents(actor.role)) quickActions.push({ href: "/students", label: "Register student", icon: Users });
  if (actor.role === "teacher" || actor.role === "dos") {
    quickActions.push({ href: "/attendance", label: "Take attendance", icon: CalendarCheck });
    quickActions.push({ href: "/exams", label: "Enter marks", icon: ClipboardList });
  }
  if (canConfigureFees(actor.role)) quickActions.push({ href: "/fees", label: "Record payment", icon: Wallet });
  if (canManageStaff(actor.role)) quickActions.push({ href: "/staff", label: "Add staff member", icon: Users });

  const notifications = state.notifications.slice(-6).reverse();

  return (
    <div>
      <PageHeader
        title={`Welcome back, ${actor.fullName.split(" ")[0]}`}
        description={`${roleLabel} · ${state.school.name} · ${new Date(`${kampalaDate()}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`}
      >
        {quickActions.slice(0, 2).map((action) => (
          <LinkButton key={action.href} href={action.href} variant="outline" size="sm">
            <action.icon /> {action.label}
          </LinkButton>
        ))}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active students" value={metrics.students} hint="Enrolled on this device's view" />
        <StatCard
          label="Awaiting approval"
          value={metrics.pendingMarks}
          tone={metrics.pendingMarks > 0 ? "warning" : "neutral"}
          hint="Mark submissions for the DOS"
        />
        <StatCard
          label="Your draft assessments"
          value={metrics.draftMarks}
          tone={metrics.draftMarks > 0 ? "info" : "neutral"}
          hint="Work saved but not submitted"
        />
        {canConfigureFees(actor.role) || actor.role === "headteacher" ? (
          <StatCard
            label="Outstanding fees"
            value={formatUgx(metrics.outstandingFees || finance.outstanding)}
            tone={metrics.outstandingFees > 0 ? "danger" : "positive"}
            hint={`${metrics.awaitingVerification} payment(s) awaiting verification`}
          />
        ) : (
          <StatCard
            label="Staff members"
            value={metrics.staff}
            hint="Active accounts in this school"
          />
        )}
      </div>

      {(metrics.conflicts > 0 || sync.failed > 0 || !sync.online) && (
        <div className="mt-4 grid gap-3">
          {!sync.online && (
            <Card className="border-amber-500/40 bg-amber-500/5">
              <CardContent className="flex items-center gap-2 pt-4 text-sm">
                <AlertTriangle className="size-4 text-amber-600" />
                {sync.paused ? "Synchronization is paused." : "You are offline."} Records below come from this device;
                new work is queued and uploads automatically when the connection returns.
              </CardContent>
            </Card>
          )}
          {sync.failed > 0 && (
            <Card className="border-red-500/40 bg-red-500/5">
              <CardContent className="flex items-center justify-between gap-3 pt-4 text-sm">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-red-600" />
                  {sync.failed} queued change(s) were rejected and need review.
                </span>
                <LinkButton href="/audit" variant="outline" size="sm">
                  Review
                </LinkButton>
              </CardContent>
            </Card>
          )}
          {metrics.conflicts > 0 && (
            <Card className="border-violet-500/40 bg-violet-500/5">
              <CardContent className="flex items-center justify-between gap-3 pt-4 text-sm">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-violet-600" />
                  {metrics.conflicts} synchronization conflict(s) recorded on the server.
                </span>
                <LinkButton href="/audit" variant="outline" size="sm">
                  Resolve
                </LinkButton>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Notifications</CardTitle>
            <CardDescription>Messages relevant to your role</CardDescription>
          </CardHeader>
          <CardContent>
            {notifications.length === 0 ? (
              <EmptyState title="Nothing yet" hint="Approvals, returns and payment notices will appear here." />
            ) : (
              <ul className="grid gap-2">
                {notifications.map((item) => (
                  <li key={item.id} className="flex items-start gap-2.5 rounded-lg border p-2.5">
                    <Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{item.title}</span>
                        {!item.read && <Badge variant="secondary">new</Badge>}
                        <span className="text-xs text-muted-foreground">
                          {new Date(item.createdAt).toLocaleString("en-GB")}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground">{item.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick actions</CardTitle>
            <CardDescription>Common tasks for your role</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            {quickActions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shortcuts for your role yet.</p>
            ) : (
              quickActions.map((action) => (
                <LinkButton key={action.href} href={action.href} variant="outline" className="justify-start">
                  <action.icon /> {action.label}
                </LinkButton>
              ))
            )}
            <LinkButton href="/appearance" variant="ghost" className="justify-start">
              Customize appearance
            </LinkButton>
          </CardContent>
        </Card>
      </div>
      <UgandaInsights />
    </div>
  );
}
