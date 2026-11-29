"use client";

/**
 * Reporting: subject performance, grade distribution and per-class summaries
 * over approved/published results, with CSV exports. Charts render from the
 * role-filtered client state, so they keep working offline.
 */

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download, FileSpreadsheet } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import {
  classSummary,
  csvDownload,
  gradeDistribution,
  subjectPerformance,
} from "@/lib/domain/reporting";
import { sortedClasses } from "@/lib/domain/classes";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

export default function ReportsPage() {
  const { state, actor } = useApp();
  const [classId, setClassId] = useState("");

  const canViewResults = ["owner", "headteacher", "dos", "teacher", "secretary"].includes(actor.role);

  const subjects = useMemo(() => {
    if (!state || !canViewResults) return [];
    return subjectPerformance(state, classId || undefined);
  }, [state, classId, canViewResults]);

  const distribution = useMemo(() => {
    if (!state || !canViewResults) return [];
    return gradeDistribution(state);
  }, [state, canViewResults]);

  const classes = useMemo(() => {
    if (!state || !canViewResults) return [];
    return classSummary(state);
  }, [state, canViewResults]);

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Reports" />
        <EmptyState title="Loading reports…" />
      </div>
    );
  }

  if (!canViewResults) {
    return (
      <div>
        <PageHeader title="Reports" />
        <EmptyState
          title="Reports are not available for your role"
          hint="Ask the owner or Director of Studies for access."
        />
      </div>
    );
  }

  const exportSubjects = () =>
    csvDownload(
      `subject-performance-${classId || "school"}.csv`,
      subjects.map((row) => ({
        subject: row.subject,
        assessments: row.assessments,
        marks: row.marks,
        average_percent: row.percent === null ? null : Number(row.percent.toFixed(1)),
        grade: row.grade,
      })),
    );

  const exportClasses = () =>
    csvDownload(
      "class-summary.csv",
      classes.map((row) => ({
        class: row.className,
        enrolled: row.enrolled,
        average_percent: row.percent === null ? null : Number(row.percent.toFixed(1)),
        attendance_rate: row.attendanceRate === null ? null : Number(row.attendanceRate.toFixed(1)),
      })),
    );

  const exportGrades = () =>
    csvDownload(
      "grade-distribution.csv",
      distribution.map((row) => ({ grade: row.label, count: row.count })),
    );

  return (
    <div>
      <PageHeader title="Reports" description="Approved and published results only.">
        <Button variant="outline" size="sm" onClick={exportSubjects} disabled={!subjects.length}>
          <Download /> Subjects CSV
        </Button>
        <Button variant="outline" size="sm" onClick={exportClasses} disabled={!classes.length}>
          <FileSpreadsheet /> Classes CSV
        </Button>
      </PageHeader>

      <div className="mb-4 grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[minmax(0,260px)] sm:items-end">
        <div className="grid gap-1.5">
          <Label>Filter subjects by class</Label>
          <FormSelect
            value={classId}
            onValueChange={setClassId}
            options={sortedClasses(state.classes, state.educationLevels).map((item) => ({ value: item.id, label: item.name }))}
            placeholder="All classes"
          />
        </div>
      </div>

      <Tabs defaultValue="performance">
        <TabsList className="mb-4">
          <TabsTrigger value="performance">Subject performance</TabsTrigger>
          <TabsTrigger value="grades">Grade distribution</TabsTrigger>
          <TabsTrigger value="classes">Class summary</TabsTrigger>
        </TabsList>

        <TabsContent value="performance">
          {subjects.length === 0 ? (
            <EmptyState
              title="No results to report yet"
              hint="Subject averages appear once assessments are approved or published."
            />
          ) : (
            <div className="rounded-xl border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-medium">Average percentage per subject</h2>
                <Button variant="ghost" size="xs" onClick={exportSubjects}>
                  <Download /> CSV
                </Button>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subjects.map((row) => ({ ...row, value: row.percent ?? 0 }))}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="subject" tick={{ fontSize: 11 }} interval={0} angle={-25} textAnchor="end" height={60} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                    <Tooltip
                      formatter={(value) => [`${Number(value).toFixed(1)}%`, "Average"]}
                      contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                    />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                      {subjects.map((_, index) => (
                        <Cell key={index} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="grades">
          {distribution.every((row) => row.count === 0) ? (
            <EmptyState title="No graded marks yet" hint="Grade distribution fills in as marks are published." />
          ) : (
            <div className="rounded-xl border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-medium">Marks per grade band</h2>
                <Button variant="ghost" size="xs" onClick={exportGrades}>
                  <Download /> CSV
                </Button>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={distribution}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value) => [value, "Marks"]}
                      contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]} fill="var(--chart-1)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="classes">
          {classes.length === 0 ? (
            <EmptyState title="No active classes" />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead>
                    <TableHead className="text-right">Enrolled</TableHead>
                    <TableHead className="text-right">Average %</TableHead>
                    <TableHead className="text-right">Attendance rate</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.map((row) => (
                    <TableRow key={row.classId}>
                      <TableCell className="font-medium">{row.className}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.enrolled}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.percent === null ? "—" : `${row.percent.toFixed(1)}%`}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.attendanceRate === null ? "—" : `${row.attendanceRate.toFixed(1)}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
