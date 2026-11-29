"use client";

import Link from "next/link";
import { Bell, BookOpen, CalendarDays, GraduationCap, LibraryBig, Megaphone, Percent, UserRound } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { libraryCategoryLabel, formatBytes } from "@/lib/domain/library";
import { studentStatusLabel } from "@/lib/domain/labels";
import { portalPlacement, resultGroups, subjectSummaries } from "@/lib/domain/portal";
import { academicYearStatusLabel } from "@/lib/domain/progression";
import { PageHeader, StatCard, EmptyState } from "@/components/shell/page-header";
import { LinkButton } from "@/components/shell/link-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function formatDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * The student's home screen. Everything shown here came from the server filtered
 * to this student — the component does no access control of its own, it simply
 * renders what the portal snapshot contains.
 */
export function StudentPortal() {
  const { state, actor, loading, sync } = useApp();

  if (loading || !state) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-40" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const placement = portalPlacement(state, actor.userId);
  if (!placement) {
    return (
      <EmptyState
        title="Your student record is not linked yet"
        hint="Your school office created a sign-in but has not connected it to a student record. Please ask them to link your admission number to this account."
      />
    );
  }
  const { student, enrollment, schoolClass, stream, year } = placement;
  const groups = resultGroups(state, student.id);
  const latest = groups[0];
  const subjects = subjectSummaries(state, student.id, enrollment?.classId);
  const library = state.libraryResources.slice(0, 5);
  const announcements = state.announcements.slice(0, 4);
  const account = state.studentAccount;

  return (
    <div>
      <PageHeader
        title={`Hello, ${student.firstName}`}
        description={`${schoolClass?.name ?? "No class yet"}${stream ? ` · ${stream.name}` : ""} · ${year?.name ?? "No academic year"} · ${state.school.name}`}
      >
        <LinkButton href="/results" variant="outline" size="sm">
          <Percent /> My results
        </LinkButton>
        <LinkButton href="/library" variant="outline" size="sm">
          <LibraryBig /> Digital library
        </LinkButton>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="flex flex-col gap-4 pt-5 sm:flex-row sm:items-center">
            {student.photo?.dataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={student.photo.dataUrl}
                alt={`${student.firstName} ${student.lastName}`}
                className="size-20 shrink-0 rounded-2xl object-cover ring-1 ring-border"
              />
            ) : (
              <span className="grid size-20 shrink-0 place-items-center rounded-2xl bg-primary/10 text-2xl font-semibold text-primary">
                {(student.firstName[0] ?? "") + (student.lastName[0] ?? "")}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold">
                  {student.firstName} {student.lastName}
                </h2>
                <Badge variant={student.status === "active" ? "default" : "secondary"}>{studentStatusLabel(student.status)}</Badge>
                {account?.status === "suspended" ? <Badge variant="destructive">account suspended</Badge> : null}
              </div>
              <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex gap-1.5">
                  <dt className="text-muted-foreground">Admission no.</dt>
                  <dd className="font-medium">{student.admissionNumber}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="text-muted-foreground">Class</dt>
                  <dd className="font-medium">
                    {schoolClass?.name ?? "—"}
                    {stream ? ` · ${stream.name}` : ""}
                  </dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="text-muted-foreground">Academic year</dt>
                  <dd className="font-medium">{year ? `${year.name} (${academicYearStatusLabel(year)})` : "—"}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt className="text-muted-foreground">Username</dt>
                  <dd className="truncate font-medium">{account?.username ?? "—"}</dd>
                </div>
              </dl>
              <div className="mt-3">
                <LinkButton href="/account" variant="ghost" size="sm" className="justify-start px-0">
                  <UserRound /> Account settings
                </LinkButton>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <StatCard
            label="Subjects this year"
            value={subjects.length}
            hint={subjects.filter((item) => item.assessments > 0).length + " with published results"}
          />
          <StatCard
            label="Latest term average"
            value={latest?.percent == null ? "—" : `${latest.percent}%`}
            tone="info"
            hint={latest ? `${latest.termName} · ${latest.yearName} · grade ${latest.grade}` : "No published results yet"}
          />
        </div>
      </div>

      {!sync.online ? (
        <Card className="mt-4 border-amber-500/40 bg-amber-500/5">
          <CardContent className="pt-4 text-sm">
            You are offline. Results and documents already opened on this device stay available; new material appears when
            the connection returns.
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Latest published results</CardTitle>
              <CardDescription>
                {latest ? `${latest.yearName} · ${latest.termName}` : "Only results published by the school appear here"}
              </CardDescription>
            </div>
            <LinkButton href="/results" variant="outline" size="sm">
              <Percent /> All results
            </LinkButton>
          </CardHeader>
          <CardContent>
            {!latest ? (
              <EmptyState
                title="No published results yet"
                hint="When your teachers' marks are approved and published by the Director of Studies, they appear here."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Subject</TableHead>
                        <TableHead>Assessment</TableHead>
                        <TableHead className="text-right">Score</TableHead>
                        <TableHead>Grade</TableHead>
                        <TableHead className="hidden sm:table-cell">Remark</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {latest.rows.map((row) => (
                        <TableRow key={row.assessmentId}>
                          <TableCell className="font-medium">{row.subject}</TableCell>
                          <TableCell className="text-muted-foreground">{row.name}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {row.score}/{row.maxMarks} <span className="text-muted-foreground">({row.percent}%)</span>
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary">{row.grade}</Badge>
                          </TableCell>
                          <TableCell className="hidden text-muted-foreground sm:table-cell">{row.remark}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <p className="mt-3 text-sm text-muted-foreground">
                  Term average <span className="font-medium text-foreground">{latest.percent}%</span> · grade{" "}
                  <span className="font-medium text-foreground">{latest.grade}</span>
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Announcements</CardTitle>
            <CardDescription>From your school</CardDescription>
          </CardHeader>
          <CardContent>
            {announcements.length === 0 ? (
              <p className="text-sm text-muted-foreground">No announcements right now.</p>
            ) : (
              <ul className="grid gap-3">
                {announcements.map((item) => (
                  <li key={item.id} className="rounded-lg border p-2.5">
                    <div className="flex items-start gap-2">
                      <Megaphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{item.title}</p>
                        <p className="whitespace-pre-line text-sm text-muted-foreground">{item.body}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{formatDate(item.createdAt)}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your subjects</CardTitle>
            <CardDescription>Subjects taught in {schoolClass?.name ?? "your class"}</CardDescription>
          </CardHeader>
          <CardContent>
            {subjects.length === 0 ? (
              <p className="text-sm text-muted-foreground">No subjects have been assigned to your class yet.</p>
            ) : (
              <ul className="grid gap-2">
                {subjects.map((subject) => (
                  <li key={subject.subject} className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{subject.subject}</p>
                      <p className="truncate text-xs text-muted-foreground">{subject.teacher ?? "Teacher not assigned"}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium tabular-nums">{subject.percent === null ? "—" : `${subject.percent}%`}</p>
                      <p className="text-xs text-muted-foreground">{subject.assessments} result(s)</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Library for your class</CardTitle>
              <CardDescription>Notes, past papers and revision material</CardDescription>
            </div>
            <LinkButton href="/library" variant="outline" size="sm">
              <BookOpen /> Browse
            </LinkButton>
          </CardHeader>
          <CardContent>
            {library.length === 0 ? (
              <p className="text-sm text-muted-foreground">No published material for your class yet.</p>
            ) : (
              <ul className="grid gap-2">
                {library.map((item) => (
                  <li key={item.id} className="rounded-lg border p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/library?resource=${item.id}`} className="truncate text-sm font-medium hover:underline">
                          {item.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {libraryCategoryLabel(item.category)} · {formatBytes(item.byteSize)}
                        </p>
                      </div>
                      <a
                        href={`/api/library/${item.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 text-xs font-medium text-primary hover:underline"
                      >
                        Open
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>School calendar</CardTitle>
          <CardDescription>Academic years and the terms you are enrolled across</CardDescription>
        </CardHeader>
        <CardContent>
          {state.academicYears.length === 0 ? (
            <p className="text-sm text-muted-foreground">Your school has not configured an academic year yet.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {[...state.academicYears]
                .sort((a, b) => b.startsOn.localeCompare(a.startsOn))
                .map((item) => (
                  <li key={item.id} className="rounded-lg border p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{item.name}</span>
                      <Badge variant={item.isCurrent ? "default" : "secondary"}>{academicYearStatusLabel(item)}</Badge>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarDays className="size-3.5" /> {formatDate(item.startsOn)} – {formatDate(item.endsOn)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {state.terms.filter((term) => term.academicYearId === item.id).map((term) => term.name).join(" · ") ||
                        "No terms"}
                    </p>
                  </li>
                ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {state.notifications.length ? (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Your notifications</CardTitle>
            <CardDescription>Messages from the school office</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {[...state.notifications]
                .reverse()
                .slice(0, 6)
                .map((item) => (
                  <li key={item.id} className="flex items-start gap-2 rounded-lg border p-2.5">
                    <Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium">{item.title}</p>
                      <p className="text-sm text-muted-foreground">{item.body}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{formatDate(item.createdAt)}</p>
                    </div>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <p className="mt-5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <GraduationCap className="size-3.5" /> Records are kept for every year you have studied, even after promotion.
      </p>
    </div>
  );
}
