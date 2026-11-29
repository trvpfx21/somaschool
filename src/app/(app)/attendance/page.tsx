"use client";

/**
 * Daily attendance. Teachers only see their assigned classes. The sheet
 * autosaves to IndexedDB (a local draft) so work survives refreshes and
 * outages, and "Save register" enqueues an attendance.save mutation that the
 * server validates on upload — including per-student version checks that
 * surface conflicts instead of silently overwriting another device.
 */

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarCheck, CheckCheck, CloudUpload, Loader2, Save } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { clearDraft, loadDraft, saveDraft } from "@/lib/client/drafts";
import { kampalaDate } from "@/lib/domain/ids";
import { sortedClasses } from "@/lib/domain/classes";
import type { AttendanceStatus } from "@/lib/domain/types";
import { analyzeAttendance } from "@/lib/domain/reasoning/attendance-reasoner";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";

const STATUSES: { value: AttendanceStatus; label: string; className: string }[] = [
  { value: "present", label: "Present", className: "data-[on=true]:bg-emerald-600 data-[on=true]:text-white" },
  { value: "absent", label: "Absent", className: "data-[on=true]:bg-red-600 data-[on=true]:text-white" },
  { value: "late", label: "Late", className: "data-[on=true]:bg-amber-500 data-[on=true]:text-white" },
  { value: "excused", label: "Excused", className: "data-[on=true]:bg-blue-600 data-[on=true]:text-white" },
];

type DraftState = Record<string, AttendanceStatus>;

export default function AttendancePage() {
  const { state, actor, enqueue, sync } = useApp();
  const [selectedClassId, setSelectedClassId] = useState("");
  const [date, setDate] = useState(kampalaDate());
  const [statuses, setStatuses] = useState<DraftState>({});
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const assignableClasses = useMemo(() => {
    if (!state) return [];
    const ordered = sortedClasses(state.classes, state.educationLevels);
    if (actor.role === "teacher") {
      const ids = new Set(state.assignments.filter((item) => item.teacherUserId === actor.userId).map((item) => item.classId));
      return ordered.filter((item) => ids.has(item.id));
    }
    return ordered.filter((item) => item.active);
  }, [state, actor]);

  // Derived selection: falls back to the first assignable class without an
  // effect, so there is never a frame with an empty class id.
  const classId = selectedClassId || assignableClasses[0]?.id || "";

  const draftKey = classId ? `attendance:${classId}:${date}` : "";

  const session = useMemo(() => {
    if (!state || !classId) return null;
    return (
      state.attendanceSessions.find(
        (item) => item.classId === classId && item.date === date && !item.subjectId,
      ) ?? null
    );
  }, [state, classId, date]);

  const serverRecords = useMemo(() => {
    if (!state || !session) return [];
    return state.attendanceRecords.filter((item) => item.sessionId === session.id);
  }, [state, session]);

  const students = useMemo(() => {
    if (!state || !classId) return [];
    return state.students
      .filter((student) => {
        const enrollment = state.enrollments.find(
          (item) => item.studentId === student.id && item.isCurrent && item.classId === classId,
        );
        return Boolean(enrollment);
      })
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  }, [state, classId]);

  // "Loading" is derived: true whenever the visible key differs from the key
  // whose draft has finished loading, so the effect sets no state
  // synchronously.
  const loadingDraft = Boolean(draftKey) && students.length > 0 && loadedDraftKey !== draftKey;

  // Load local draft first; fall back to the last synchronized server records.
  useEffect(() => {
    let alive = true;
    if (!draftKey || !students.length) return;
    void (async () => {
      const draft = await loadDraft<DraftState>(draftKey);
      if (!alive) return;
      if (draft) {
        setStatuses(draft.value);
        setDraftSavedAt(draft.savedAt);
      } else {
        const fromServer: DraftState = {};
        for (const record of serverRecords) fromServer[record.studentId] = record.status;
        setStatuses(fromServer);
        setDraftSavedAt(null);
      }
      setLoadedDraftKey(draftKey);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, students.length, serverRecords.length]);

  const setStatus = (studentId: string, status: AttendanceStatus) => {
    setStatuses((current) => {
      const next = { ...current, [studentId]: status };
      if (draftKey) {
        void saveDraft(draftKey, next).then(() => setDraftSavedAt(new Date().toISOString()));
      }
      return next;
    });
  };

  const markAllPresent = () => {
    const next: DraftState = {};
    for (const student of students) next[student.id] = "present";
    setStatuses(next);
    if (draftKey) {
      void saveDraft(draftKey, next).then(() => setDraftSavedAt(new Date().toISOString()));
    }
  };

  const attendanceFindings = useMemo(() => {
    if (!state) return [];
    return analyzeAttendance(state);
  }, [state]);

  const queuedForClass = sync.items.filter(
    (item) =>
      item.type === "attendance.save" &&
      (item.payload as { classId?: string }).classId === classId &&
      (item.payload as { date?: string }).date === date,
  );

  const submit = async () => {
    if (!classId || !students.length) return;
    const records = students
      .filter((student) => statuses[student.id])
      .map((student) => ({ studentId: student.id, status: statuses[student.id] }));
    if (!records.length) {
      toast.error("Nothing marked yet.");
      return;
    }
    const expectedVersions: Record<string, number> = {};
    for (const record of serverRecords) expectedVersions[record.studentId] = record.version;
    setSaving(true);
    try {
      await enqueue({
        type: "attendance.save",
        payload: {
          classId,
          date,
          records,
          expectedVersions,
          academicYearId: state?.school.academicYearId,
        },
      });
      if (draftKey) await clearDraft(draftKey);
      setDraftSavedAt(null);
      toast.success(sync.online ? "Register saved and synchronizing." : "Register saved on this device — it will upload when you are back online.");
    } finally {
      setSaving(false);
    }
  };

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Attendance" />
        <EmptyState title="Loading attendance…" />
      </div>
    );
  }

  if (!assignableClasses.length) {
    return (
      <div>
        <PageHeader title="Attendance" description="Record who is in class each day." />
        <EmptyState
          title="No classes assigned"
          hint={actor.role === "teacher" ? "Ask the owner or DOS to assign you a class and subject." : "Configure classes in Academics first."}
        />
      </div>
    );
  }

  const summary = STATUSES.map((item) => ({
    ...item,
    count: Object.values(statuses).filter((value) => value === item.value).length,
  }));

  return (
    <div>
      <PageHeader
        title="Attendance"
        description={actor.role === "teacher" ? "Your assigned classes only." : "School-wide registers."}
      >
        <Button variant="outline" size="sm" onClick={markAllPresent}>
          <CheckCheck /> All present
        </Button>
        <Button size="sm" onClick={() => void submit()} disabled={saving || loadingDraft}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save />} Save register
        </Button>
      </PageHeader>

      {attendanceFindings.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-amber-500/40 bg-amber-500/20 text-amber-700 dark:text-amber-300 font-medium">
              Reasoning Engine
            </Badge>
            <span>
              Detected <strong>{attendanceFindings.length}</strong> attendance risk alerts (chronic absenteeism or consecutive unexcused absences).
            </span>
          </div>
          <a href="/reasoning" className="font-semibold underline hover:text-amber-900 dark:hover:text-amber-100">
            View in Hub
          </a>
        </div>
      )}

      <div className="mb-4 grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[minmax(0,260px)_auto_1fr] sm:items-end">
        <div className="grid gap-1.5">
          <Label>Class</Label>
          <FormSelect
            value={classId}
            onValueChange={setSelectedClassId}
            options={assignableClasses.map((item) => ({ value: item.id, label: item.name }))}
            placeholder="Select class…"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="att-date">Date</Label>
          <Input id="att-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="sm:w-44" />
        </div>
        <div className="flex flex-wrap items-center justify-start gap-2 text-xs sm:justify-end">
          {summary.map((item) => (
            <Badge key={item.value} variant="outline" className="gap-1.5">
              <span className={cn("size-2 rounded-full", item.value === "present" ? "bg-emerald-600" : item.value === "absent" ? "bg-red-600" : item.value === "late" ? "bg-amber-500" : "bg-blue-600")} />
              {item.label}: {item.count}
            </Badge>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {draftSavedAt ? (
          <Badge variant="outline">
            <Save /> Draft saved locally at {new Date(draftSavedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </Badge>
        ) : (
          <Badge variant="outline">No local draft yet</Badge>
        )}
        {serverRecords.length > 0 && <span>Last synchronized register: {serverRecords.length} record(s).</span>}
        {queuedForClass.length > 0 && (
          <Badge className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400" variant="outline">
            <CloudUpload className="size-3" /> {queuedForClass.length} save(s) waiting to sync
          </Badge>
        )}
        {serverRecords.some((record) => record.status === "present" || record.status === "absent") && (
          <span className="flex items-center gap-1">
            <CalendarCheck className="size-3.5" /> Server copy loaded
          </span>
        )}
      </div>

      {students.length === 0 ? (
        <EmptyState title="No students in this class" hint="Enrol students from the Students page." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <ul className="divide-y">
            {students.map((student) => {
              const current = statuses[student.id];
              return (
                <li key={student.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {student.firstName} {student.lastName}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{student.admissionNumber}</div>
                  </div>
                  <div className="flex gap-1" role="group" aria-label={`Attendance for ${student.firstName}`}>
                    {STATUSES.map((option) => (
                      <Button
                        key={option.value}
                        size="xs"
                        variant="outline"
                        data-on={current === option.value}
                        className={option.className}
                        onClick={() => setStatus(student.id, option.value)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
