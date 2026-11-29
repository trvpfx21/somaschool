"use client";

/**
 * Assessments and the marks workflow: teachers create assessments and enter
 * marks as offline drafts (queued with per-student version checks), then move
 * results through submit → approve → publish. Approval and publication are
 * server-locked to online use, and report cards aggregate published results
 * per student using the school's grading scale.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ClipboardList,
  CloudUpload,
  FileCheck2,
  Loader2,
  Plus,
  Printer,
  Send,
  Undo2,
} from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { canApproveMarks, canPublishMarks } from "@/lib/domain/permissions";
import { gradeForScore } from "@/lib/domain/grading";
import { studentAggregate } from "@/lib/domain/reporting";
import { sortedClasses } from "@/lib/domain/classes";
import { validateAcademicRecords } from "@/lib/domain/reasoning/academic-validator";
import { assessmentTypeLabel, markStatusLabel, markStatusPhrase } from "@/lib/domain/labels";
import type { Assessment, Mark, MarkStatus, Student } from "@/lib/domain/types";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const STATUS_STYLE: Record<MarkStatus, string> = {
  draft: "border-border",
  submitted: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400",
  returned: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  approved: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400",
  published: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
};

export default function ExamsPage() {
  const { state, actor, enqueue, sync } = useApp();
  const [createOpen, setCreateOpen] = useState(false);
  const [openAssessment, setOpenAssessment] = useState<string | null>(null);
  const [reportFor, setReportFor] = useState<string>("");

  const canCreate = ["teacher", "dos", "owner"].includes(actor.role);
  const canApprove = canApproveMarks(actor.role);
  const canPublish = canPublishMarks(actor.role);

  const workflow = useMemo(() => {
    if (!state) return [];
    return state.assessments
      .map((assessment) => {
        const class_ = state.classes.find((item) => item.id === assessment.classId);
        const subject = state.subjects.find((item) => item.id === assessment.subjectId);
        const term = state.terms.find((item) => item.id === assessment.termId);
        const marks = state.marks.filter((item) => item.assessmentId === assessment.id);
        const entered = marks.filter((item) => item.score !== null).length;
        return {
          assessment,
          className: class_?.name ?? "—",
          subjectName: subject?.name ?? "—",
          termName: term?.name ?? "—",
          marks,
          entered,
          total: marks.length,
        };
      })
      .sort((a, b) => b.assessment.createdAt.localeCompare(a.assessment.createdAt));
  }, [state]);

  const active = useMemo(() => {
    if (!state || !openAssessment) return null;
    return workflow.find((item) => item.assessment.id === openAssessment) ?? null;
  }, [state, openAssessment, workflow]);

  const reportStudents = useMemo(() => {
    if (!state || !reportFor) return [];
    return state.students
      .filter((student) =>
        state.enrollments.some(
          (item) => item.studentId === student.id && item.classId === reportFor && item.isCurrent,
        ),
      )
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  }, [state, reportFor]);

  // Must run before the loading return: a hook after an early return changes
  // the hook order between the first (no state) and later renders.
  const academicFindings = useMemo(() => {
    if (!state) return [];
    return validateAcademicRecords(state);
  }, [state]);

  const gradeScale = state?.gradingScales[0];

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Exams & marks" />
        <EmptyState title="Loading assessments…" hint="If you are offline, the cached copy on this device appears." />
      </div>
    );
  }

  const schoolLogo = state.school.logoDataUrl ?? "";
  const reportClassName = state.classes.find((item) => item.id === reportFor)?.name ?? "";
  const yearName = state.academicYears.find((item) => item.id === state.school.academicYearId)?.name ?? "";
  const termName = state.terms.find((item) => item.id === state.school.termId)?.name ?? "";

  const transition = async (assessment: Assessment, toStatus: MarkStatus, reason?: string) => {
    const requiresOnline = toStatus === "approved" || toStatus === "published";
    await enqueue({
      type: "marks.transition",
      payload: { assessmentId: assessment.id, toStatus, reason },
      requiresOnline,
    });
    if (requiresOnline && !sync.online) {
      toast.success("Queued — approval/publishing will run once the connection is live.");
    } else {
      toast.success(`Results moved to ${toStatus}.`);
    }
  };

  return (
    <div>
      <PageHeader
        title="Exams & marks"
        description="Draft → submit → approve → publish."
      >
        {canCreate && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus /> New assessment
          </Button>
        )}
      </PageHeader>

      {academicFindings.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-amber-500/40 bg-amber-500/20 text-amber-700 dark:text-amber-300 font-medium">
              Reasoning Engine
            </Badge>
            <span>
              Detected <strong>{academicFindings.length}</strong> academic validation issues (missing marks, out of range, or incomplete continuous assessments).
            </span>
          </div>
          <a href="/reasoning" className="font-semibold underline hover:text-amber-900 dark:hover:text-amber-100">
            View details
          </a>
        </div>
      )}

      <Tabs defaultValue="assessments">
        <TabsList className="mb-4">
          <TabsTrigger value="assessments">Assessments</TabsTrigger>
          <TabsTrigger value="reports">Report cards</TabsTrigger>
        </TabsList>

        <TabsContent value="assessments">
          {workflow.length === 0 ? (
            <EmptyState
              title="No assessments yet"
              hint={canCreate ? "Create the first assessment to start entering marks." : "Your teacher has not created assessments yet."}
            />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Assessment</TableHead>
                    <TableHead>Class / subject</TableHead>
                    <TableHead>Term</TableHead>
                    <TableHead className="text-right">Marks entered</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workflow.map((row) => (
                    <TableRow key={row.assessment.id}>
                      <TableCell className="font-medium">
                        {row.assessment.name}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {assessmentTypeLabel(row.assessment.type)} · max {row.assessment.maxMarks}
                        </span>
                      </TableCell>
                      <TableCell>{row.className} · {row.subjectName}</TableCell>
                      <TableCell className="text-muted-foreground">{row.termName}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.entered}/{row.total}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={STATUS_STYLE[row.assessment.status]}>
                          {markStatusLabel(row.assessment.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button size="xs" variant="outline" onClick={() => setOpenAssessment(row.assessment.id)}>
                            <ClipboardList /> Marks
                          </Button>
                          {row.assessment.status === "draft" && (
                            <Button
                              size="xs"
                              onClick={() => void transition(row.assessment, "submitted")}
                              disabled={row.entered < row.total}
                              title={row.entered < row.total ? "Enter every mark before submitting." : "Submit for review"}
                            >
                              <Send /> Submit
                            </Button>
                          )}
                          {row.assessment.status === "submitted" && canApprove && (
                            <Button size="xs" variant="outline" onClick={() => void transition(row.assessment, "approved")}>
                              <FileCheck2 /> Approve
                            </Button>
                          )}
                          {row.assessment.status === "approved" && canPublish && (
                            <Button size="xs" onClick={() => void transition(row.assessment, "published")}>
                              Publish
                            </Button>
                          )}
                          {row.assessment.status === "submitted" && canApprove && (
                            <Button size="xs" variant="ghost" onClick={() => void transition(row.assessment, "returned")}>
                              <Undo2 /> Return
                            </Button>
                          )}
                          {row.assessment.status === "published" && canPublish && (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => {
                                const reason = window.prompt("Reason for reopening published results:");
                                if (reason) void transition(row.assessment, "draft", reason);
                              }}
                            >
                              <Undo2 /> Reopen
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="reports">
          <div className="mb-4 grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[minmax(0,280px)_auto] sm:items-end print:hidden">
            <div className="grid gap-1.5">
              <Label>Class</Label>
              <FormSelect
                value={reportFor}
                onValueChange={setReportFor}
                options={sortedClasses(state.classes, state.educationLevels).map((item) => ({ value: item.id, label: item.name }))}
                placeholder="Select class…"
              />
            </div>
            {reportFor && (
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer /> Print report cards
              </Button>
            )}
          </div>

          {!reportFor ? (
            <EmptyState title="Select a class" hint="Report cards aggregate published/approved results per student." />
          ) : reportStudents.length === 0 ? (
            <EmptyState title="No students in this class" />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {reportStudents.map((student: Student) => {
                const report = studentAggregate(state, student.id);
                return (
                  <div key={student.id} className="break-inside-avoid rounded-xl border bg-card p-4 print:break-inside-avoid">
                    <div className="mb-3 flex items-start justify-between gap-3 border-b pb-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {schoolLogo ? (
                          // eslint-disable-next-line @next/next/no-img-element -- stored data URLs must not be re-encoded
                          <img
                            src={schoolLogo}
                            alt=""
                            className="size-12 shrink-0 rounded border bg-background object-contain"
                            onError={(event) => {
                              event.currentTarget.style.display = "none";
                            }}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold">{state.school.name}</div>
                          <div className="text-xs text-muted-foreground">Report card</div>
                          <div className="text-xs text-muted-foreground">
                            {[reportClassName, yearName, termName].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </div>
                      {student.photo?.dataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a broken photo must never break the report
                        <img
                          src={student.photo.dataUrl}
                          alt=""
                          className="size-16 shrink-0 rounded border bg-background object-contain"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                        />
                      ) : null}
                    </div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">
                          {student.firstName} {student.lastName}
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">{student.admissionNumber}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-semibold tabular-nums">
                          {report.overall === null ? "—" : `${report.overall.toFixed(1)}%`}
                        </div>
                        <Badge variant="outline">{report.overallGrade}</Badge>
                      </div>
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Subject</TableHead>
                          <TableHead className="text-right">%</TableHead>
                          <TableHead className="text-right">Grade</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.subjects
                          .filter((item) => item.percent !== null)
                          .map((item) => (
                            <TableRow key={item.subjectId}>
                              <TableCell>{item.subject}</TableCell>
                              <TableCell className="text-right tabular-nums">
                                {item.percent?.toFixed(1)}
                              </TableCell>
                              <TableCell className="text-right">
                                <Badge variant="outline">{item.grade}</Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        {report.subjects.every((item) => item.percent === null) && (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground">
                              No published results yet.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                    {gradeScale && report.overall !== null && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {gradeForScore(gradeScale, report.overall, 100).remark}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Marks entry */}
      <MarksDialog
        assessment={active}
        onClose={() => setOpenAssessment(null)}
        canEdit={Boolean(active && ["draft", "returned"].includes(active.assessment.status) && (actor.role !== "teacher" || active.assessment.teacherUserId === actor.userId))}
        onSave={(assessment, scores, expectedVersions) =>
          void enqueue({
            type: "marks.saveDraft",
            payload: { assessmentId: assessment.id, scores, expectedVersions },
          }).then(() => {
            toast.success(sync.online ? "Marks saved." : "Marks saved on this device; they will upload when online.");
          })
        }
      />

      {createOpen && (
        <CreateAssessmentDialog onClose={() => setCreateOpen(false)} />
      )}
    </div>
  );
}

function MarksDialog({
  assessment,
  onClose,
  canEdit,
  onSave,
}: {
  assessment: {
    assessment: Assessment;
    marks: Mark[];
    entered: number;
    total: number;
    className: string;
    subjectName: string;
  } | null;
  onClose: () => void;
  canEdit: boolean;
  onSave: (assessment: Assessment, scores: { studentId: string; score: number | null }[], expectedVersions: Record<string, number>) => void;
}) {
  const { state, sync } = useApp();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  if (!assessment || !state) return null;

  const { assessment: record, marks } = assessment;
  const students = marks.map((mark) => {
    const student = state.students.find((item) => item.id === mark.studentId);
    return { mark, student };
  });

  const queued = sync.items.filter(
    (item) => item.type === "marks.saveDraft" && (item.payload as { assessmentId?: string }).assessmentId === record.id,
  ).length;

  const submit = () => {
    const scores: { studentId: string; score: number | null }[] = [];
    const expectedVersions: Record<string, number> = {};
    for (const { mark } of students) {
      const raw = draft[mark.studentId];
      if (raw !== undefined) {
        const parsed = raw.trim() === "" ? null : Number(raw);
        if (parsed !== null && (Number.isNaN(parsed) || parsed < 0 || parsed > record.maxMarks)) {
          toast.error(`Score must be between 0 and ${record.maxMarks}.`);
          return;
        }
        scores.push({ studentId: mark.studentId, score: parsed });
      }
      expectedVersions[mark.studentId] = mark.version;
    }
    if (!scores.length) {
      toast.error("No changes to save.");
      return;
    }
    setSaving(true);
    onSave(record, scores, expectedVersions);
    setDraft({});
    setSaving(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {record.name} — {assessment.subjectName}
          </DialogTitle>
          <DialogDescription>
            {assessment.className} · maximum {record.maxMarks} marks · {assessment.entered}/{assessment.total} entered
            {record.status !== "draft" && record.status !== "returned" ? ` · results are ${markStatusPhrase(record.status)}` : ""}
          </DialogDescription>
        </DialogHeader>

        {queued > 0 && (
          <Badge variant="outline" className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400">
            <CloudUpload className="size-3" /> {queued} queued save(s)
          </Badge>
        )}

        <div className="max-h-[50vh] overflow-y-auto rounded-lg border">
          <ul className="divide-y">
            {students.map(({ mark, student }) => {
              const value = draft[mark.studentId] ?? (mark.score === null ? "" : String(mark.score));
              const score = value.trim() === "" ? null : Number(value);
              const grade =
                score === null || Number.isNaN(score)
                  ? null
                  : gradeForScore(state.gradingScales[0], (score / record.maxMarks) * 100, 100);
              return (
                <li key={mark.id} className="flex items-center gap-3 p-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">
                      {student ? `${student.firstName} ${student.lastName}` : mark.studentId}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {student?.admissionNumber ?? ""}
                    </div>
                  </div>
                  {grade && (
                    <Badge variant="outline" className="shrink-0">
                      {grade.label}
                    </Badge>
                  )}
                  <Input
                    type="number"
                    min={0}
                    max={record.maxMarks}
                    value={value}
                    disabled={!canEdit}
                    onChange={(event) => setDraft((current) => ({ ...current, [mark.studentId]: event.target.value }))}
                    className="h-7 w-20 text-right tabular-nums"
                    aria-label={`Score for ${student?.firstName ?? mark.studentId}`}
                  />
                </li>
              );
            })}
          </ul>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {canEdit && (
            <Button onClick={submit} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Save marks
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateAssessmentDialog({ onClose }: { onClose: () => void }) {
  const { state, enqueue, actor } = useApp();
  const [saving, setSaving] = useState(false);
  // Assessment creation flows through the offline queue like any other mutation.
  const [form, setForm] = useState({
    name: "",
    assessmentType: "exam" as "exam" | "test" | "coursework",
    classId: "",
    subjectId: "",
    termId: state?.school.termId ?? "",
    maxMarks: "100",
    weight: "1",
    teacherUserId: actor.userId,
  });

  if (!state) return null;

  const teachers = state.memberships.filter((item) => item.role === "teacher" && item.active);

  const submit = async () => {
    if (!form.name.trim() || !form.classId || !form.subjectId) {
      toast.error("Name, class and subject are required.");
      return;
    }
    setSaving(true);
    try {
      await enqueue({
        type: "assessment.create",
        payload: {
          ...form,
          maxMarks: Number(form.maxMarks) || 100,
          weight: Number(form.weight) || 1,
          academicYearId: state.school.academicYearId,
        },
      });
      toast.success("Assessment created.");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New assessment</DialogTitle>
          <DialogDescription>Creates draft mark rows for every student in the class.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="asm-name">Name</Label>
            <Input id="asm-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Mid-term exam" />
          </div>
          <div className="grid gap-1.5">
            <Label>Type</Label>
            <FormSelect
              value={form.assessmentType}
              onValueChange={(value) => setForm({ ...form, assessmentType: value as typeof form.assessmentType })}
              options={[
                { value: "exam", label: "Exam" },
                { value: "test", label: "Test" },
                { value: "coursework", label: "Coursework" },
              ]}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Class</Label>
            <FormSelect
              value={form.classId}
              onValueChange={(value) => setForm({ ...form, classId: value })}
              options={sortedClasses(state.classes, state.educationLevels)
                .filter((item) => item.active)
                .map((item) => ({ value: item.id, label: item.name }))}
              placeholder="Select class…"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Subject</Label>
            <FormSelect
              value={form.subjectId}
              onValueChange={(value) => setForm({ ...form, subjectId: value })}
              options={state.subjects.map((item) => ({ value: item.id, label: item.name }))}
              placeholder="Select subject…"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="asm-max">Max marks</Label>
              <Input id="asm-max" type="number" min={1} value={form.maxMarks} onChange={(event) => setForm({ ...form, maxMarks: event.target.value })} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="asm-weight">Weight</Label>
              <Input id="asm-weight" type="number" min={1} value={form.weight} onChange={(event) => setForm({ ...form, weight: event.target.value })} />
            </div>
          </div>
          {["dos", "owner"].includes(actor.role) && teachers.length > 0 && (
            <div className="grid gap-1.5">
              <Label>Teacher</Label>
              <FormSelect
                value={form.teacherUserId}
                onValueChange={(value) => setForm({ ...form, teacherUserId: value })}
                options={teachers.map((item) => {
                  const user = state.users.find((candidate) => candidate.id === item.userId);
                  return { value: item.userId, label: user?.fullName ?? user?.email ?? item.userId };
                })}
              />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
