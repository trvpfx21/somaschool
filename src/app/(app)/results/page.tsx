"use client";

import { useMemo, useState } from "react";
import { CalendarRange, History } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormSelect } from "@/components/shell/form-select";
import { EmptyState, PageHeader, StatCard } from "@/components/shell/page-header";
import { RoleGate } from "@/components/shell/role-gate";
import { portalPlacement, resultGroups, subjectSummaries } from "@/lib/domain/portal";
import { progressionKindLabel } from "@/lib/domain/progression";

export default function ResultsPage() {
  return (
    <RoleGate roles={["student"]} title="Results are available in the student portal">
      <StudentResults />
    </RoleGate>
  );
}

function StudentResults() {
  const { state, actor, loading } = useApp();
  const [yearId, setYearId] = useState<string>("");
  const [termId, setTermId] = useState<string>("");

  const placement = state ? portalPlacement(state, actor.userId) : null;
  const groups = useMemo(
    () => (state && placement ? resultGroups(state, placement.student.id) : []),
    [state, placement],
  );

  if (loading || !state) return <Skeleton className="h-64" />;
  if (!placement) {
    return (
      <EmptyState
        title="No student record linked"
        hint="Your sign-in is not yet connected to a student record. Ask the school office to link your account."
      />
    );
  }
  const { student, enrollment, schoolClass, stream } = placement;

  const filtered = groups.filter((group) => (!yearId || group.academicYearId === yearId) && (!termId || group.termId === termId));
  const allRows = groups.flatMap((group) => group.rows);
  const overall = allRows.length ? allRows.reduce((sum, row) => sum + row.percent, 0) / allRows.length : null;
  const best = [...allRows].sort((a, b) => b.percent - a.percent)[0];

  const yearOptions = [...state.academicYears]
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn))
    .map((item) => ({ value: item.id, label: item.name }));
  const termOptions = state.terms
    .filter((item) => !yearId || item.academicYearId === yearId)
    .map((item) => ({ value: item.id, label: item.name }));

  const history = state.enrollments
    .filter((item) => item.studentId === student.id)
    .map((item) => ({
      enrollment: item,
      year: state.academicYears.find((year) => year.id === item.academicYearId),
      schoolClass: state.classes.find((entry) => entry.id === item.classId),
      stream: item.streamId ? state.streams.find((entry) => entry.id === item.streamId) : undefined,
    }))
    .sort((a, b) => (b.year?.startsOn ?? "").localeCompare(a.year?.startsOn ?? ""));

  return (
    <div>
      <PageHeader
        title="My results"
        description={`${student.firstName} ${student.lastName} · ${student.admissionNumber} · ${schoolClass?.name ?? "No class"}${stream ? ` · ${stream.name}` : ""}`}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Overall average"
          value={overall === null ? "—" : `${Math.round(overall * 100) / 100}%`}
          tone="info"
          hint={`${allRows.length} published result(s)`}
        />
        <StatCard
          label="Best subject"
          value={best?.subject ?? "—"}
          tone="positive"
          hint={best ? `${best.percent}% · grade ${best.grade}` : "No results yet"}
        />
        <StatCard label="Terms with results" value={groups.length} hint="Across all academic years" />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Filter results</CardTitle>
          <CardDescription>By academic year and term</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Academic year</span>
            <FormSelect
              value={yearId}
              onValueChange={(next) => {
                setYearId(next);
                setTermId("");
              }}
              options={yearOptions}
              placeholder="All years"
            />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Term</span>
            <FormSelect value={termId} onValueChange={setTermId} options={termOptions} placeholder="All terms" />
          </div>
          {yearId || termId ? (
            <button
              type="button"
              className="text-left text-sm font-medium text-primary hover:underline"
              onClick={() => {
                setYearId("");
                setTermId("");
              }}
            >
              Clear filters
            </button>
          ) : null}
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4">
        {filtered.length === 0 ? (
          <EmptyState
            title="No published results for this selection"
            hint="Marks appear only once they have been published by the Director of Studies. Draft and submitted marks stay with your teachers."
          />
        ) : (
          filtered.map((group) => (
            <Card key={group.key}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle>{group.termName}</CardTitle>
                  <CardDescription>{group.yearName}</CardDescription>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold tabular-nums">{group.percent}%</p>
                  <Badge variant="secondary">Grade {group.grade}</Badge>
                  <p className="mt-1 text-xs text-muted-foreground">{group.remark}</p>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Subject</TableHead>
                        <TableHead>Assessment</TableHead>
                        <TableHead className="text-right">Score</TableHead>
                        <TableHead className="text-right">%</TableHead>
                        <TableHead>Grade</TableHead>
                        <TableHead className="hidden md:table-cell">Remarks</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {group.rows.map((row) => (
                        <TableRow key={row.assessmentId}>
                          <TableCell className="font-medium">{row.subject}</TableCell>
                          <TableCell className="text-muted-foreground">{row.name}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {row.score}/{row.maxMarks}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{row.percent}</TableCell>
                          <TableCell>
                            <Badge variant="secondary">{row.grade}</Badge>
                          </TableCell>
                          <TableCell className="hidden text-muted-foreground md:table-cell">{row.remark}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Subject summary</CardTitle>
          <CardDescription>Average of every published result in {schoolClass?.name ?? "your class"}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead className="text-right">Results</TableHead>
                  <TableHead className="text-right">Average</TableHead>
                  <TableHead>Grade</TableHead>
                  <TableHead className="hidden sm:table-cell">Teacher</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {subjectSummaries(state, student.id, enrollment?.classId).map((subject) => (
                  <TableRow key={subject.subject}>
                    <TableCell className="font-medium">{subject.subject}</TableCell>
                    <TableCell className="text-right tabular-nums">{subject.assessments}</TableCell>
                    <TableCell className="text-right tabular-nums">{subject.percent === null ? "—" : `${subject.percent}%`}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{subject.grade}</Badge>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{subject.teacher ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="size-4" /> Academic history
          </CardTitle>
          <CardDescription>Every class you have been placed in, including before promotion</CardDescription>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No class placements recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Year</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Stream</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((entry) => (
                    <TableRow key={entry.enrollment.id}>
                      <TableCell className="font-medium">{entry.year?.name ?? "—"}</TableCell>
                      <TableCell>{entry.schoolClass?.name ?? "—"}</TableCell>
                      <TableCell>{entry.stream?.name ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{entry.enrollment.startsOn}</TableCell>
                      <TableCell>
                        <Badge variant={entry.enrollment.isCurrent ? "default" : "secondary"}>
                          {entry.enrollment.isCurrent ? "Current" : entry.enrollment.endsOn ? `Ended ${entry.enrollment.endsOn}` : "Past"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {state.promotionDecisions.length ? (
            <ul className="mt-4 grid gap-2">
              {state.promotionDecisions.map((decision) => {
                const fromYear = state.academicYears.find((item) => item.id === decision.fromYearId);
                const toClass = state.classes.find((item) => item.id === decision.toClassId);
                return (
                  <li key={decision.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
                    <CalendarRange className="size-4 text-muted-foreground" />
                    <span className="font-medium">{fromYear?.name ?? "Academic year"}</span>
                    <Badge variant="secondary">{progressionKindLabel(decision.kind)}</Badge>
                    {toClass ? <span className="text-muted-foreground">→ {toClass.name}</span> : null}
                    {decision.note ? <span className="text-muted-foreground">{decision.note}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
