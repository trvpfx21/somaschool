"use client";

/**
 * Timetable: the weekly grid staff actually read, the setup that feeds it
 * (school days, lesson length, periods, rooms) and the clash review that has
 * to be clear before a version can be published.
 *
 * Everything here travels through the same mutation engine as the rest of the
 * app. The page runs `validateTimetable` on a proposed change first so the
 * clash appears in front of the user instead of dying silently in the sync
 * queue, and the server runs the identical validator before anything is
 * stored. Editing and publishing are gated by `canManageTimetable` here and
 * again in the engine — teachers get the same grid, read-only.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertTriangle, CalendarDays, Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { canManageTimetable } from "@/lib/domain/permissions";
import { sortedClasses } from "@/lib/domain/classes";
import { createId, kampalaDate, nowIso } from "@/lib/domain/ids";
import { WEEKDAYS } from "@/lib/domain/types";
import type { Period, Room, TimetableLesson, Weekday } from "@/lib/domain/types";
import {
  generateTimetable,
  validateTimetable,
  type ConflictCode,
  type TimetableConflict,
  type TimetableContext,
  type UnplacedAssignment,
} from "@/lib/domain/timetable";
import { analyzeTimetable } from "@/lib/domain/reasoning/timetable-reasoner";
import type { ClientState } from "@/lib/server/public-state";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
import { cn } from "cn";

type Dispatch = (type: string, payload: Record<string, unknown>, label: string) => Promise<boolean>;

const DAY_LABELS: Record<Weekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

const KIND_LABELS: Record<Period["kind"], string> = {
  lesson: "Lesson",
  break: "Break",
  lunch: "Lunch",
  assembly: "Assembly",
};

/** Clash codes in words a timetable committee uses, not internal tokens. */
const CONFLICT_LABELS: Record<ConflictCode, string> = {
  teacher_clash: "Teacher double-booked",
  class_clash: "Class double-booked",
  stream_clash: "Stream double-booked",
  room_clash: "Room double-booked",
  non_lesson_period: "Scheduled into a break",
  teacher_unavailable: "Teacher unavailable",
  inactive_assignment: "Assignment no longer active",
  missing_assignment: "Assignment missing",
  branch_mismatch: "Wrong campus",
  duration_mismatch: "Period length differs",
  room_capacity: "Room too small",
  room_inactive: "Room not in use",
  unknown_period: "Period no longer exists",
  missing_required_period: "Not enough periods a week",
};

/**
 * The exact context the server validates against: the whole authorised school
 * (not the branch-filtered view) plus the version's branch, so a change that
 * passes here passes in the engine too.
 */
function contextFor(school: ClientState, branchId?: string): TimetableContext {
  const classSizes: Record<string, number> = {};
  for (const enrollment of school.enrollments) {
    if (!enrollment.isCurrent) continue;
    if (enrollment.streamId) {
      const streamKey = `${enrollment.classId}:${enrollment.streamId}`;
      classSizes[streamKey] = (classSizes[streamKey] ?? 0) + 1;
    }
    classSizes[enrollment.classId] = (classSizes[enrollment.classId] ?? 0) + 1;
  }
  return {
    periods: school.periods,
    rooms: school.rooms,
    assignments: school.assignments,
    availability: school.teacherAvailability,
    classSizes,
    lessonDurationMinutes: school.school.timetableConfig?.lessonDurationMinutes,
    days: school.school.timetableConfig?.days,
    branchId,
  };
}

export default function TimetablePage() {
  const { state, rawState, actor, enqueue, sync, branchFilter } = useApp();
  const canEdit = canManageTimetable(actor.role);

  const [tab, setTab] = useState("week");
  // Only the choice the user actually made is stored. With no explicit choice
  // the newest draft is shown, so a freshly created draft opens as soon as it
  // synchronizes — the client never has to learn its server-generated id.
  const [pinnedVersionId, setPinnedVersionId] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState("");
  const [teacherFilter, setTeacherFilter] = useState("");
  const [cell, setCell] = useState<{ day: Weekday; periodId: string } | null>(null);
  const [periodDialog, setPeriodDialog] = useState<{ period: Period | null } | null>(null);
  const [roomDialog, setRoomDialog] = useState<{ room: Room | null } | null>(null);
  const [previewConflicts, setPreviewConflicts] = useState<TimetableConflict[]>([]);
  const [unplaced, setUnplaced] = useState<UnplacedAssignment[]>([]);
  // School-day settings. `null` shows what the school already has; once the
  // user edits a field the draft wins, so typing is never fought by a refresh.
  const [configDraft, setConfigDraft] = useState<{ days: Weekday[]; duration: string } | null>(null);
  /** mutation id → what the user was trying to do, so a server rejection can
   * be reported in those words instead of as an anonymous queue entry. */
  const pending = useRef(new Map<string, string>());

  const timetableReasoning = useMemo(() => {
    if (!state) return [];
    return analyzeTimetable(state);
  }, [state]);
  // Guidance ("no timetable yet") is informational, not a clash to warn about.
  const timetableProblems = timetableReasoning.filter((finding) => finding.severity !== "info");

  const versions = useMemo(
    () => [...(state?.timetableVersions ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state],
  );
  const version =
    versions.find((item) => item.id === pinnedVersionId) ??
    versions.find((item) => item.status === "draft") ??
    versions[0] ??
    null;
  const versionId = version?.id;
  const versionBranchId = version?.branchId;

  // Validation runs on the same lesson set and context the server sees.
  const conflicts = useMemo(
    () =>
      state && versionId
        ? validateTimetable(
            state.timetableLessons.filter((item) => item.versionId === versionId),
            contextFor(rawState ?? state, versionBranchId),
          )
        : [],
    [state, rawState, versionId, versionBranchId],
  );
  const clashIds = useMemo(() => {
    const ids = new Set<string>();
    for (const conflict of [...conflicts, ...previewConflicts]) for (const id of conflict.lessonIds) ids.add(id);
    return ids;
  }, [conflicts, previewConflicts]);

  const configForm = configDraft ?? {
    days: state?.school.timetableConfig?.days?.length
      ? state.school.timetableConfig.days
      : (["mon", "tue", "wed", "thu", "fri"] as Weekday[]),
    duration: String(state?.school.timetableConfig?.lessonDurationMinutes ?? 40),
  };

  // Server rejections arrive through the sync queue, never through the
  // enqueue promise — watch the queue so a refused save is never silent.
  useEffect(() => {
    for (const [id, label] of [...pending.current]) {
      const item = sync.items.find((queued) => queued.id === id);
      if (!item) {
        pending.current.delete(id);
      } else if (item.status === "failed" || item.status === "conflict") {
        pending.current.delete(id);
        toast.error(`${label} was not saved: ${item.error ?? "the server refused it."}`);
      }
    }
  }, [sync.items]);

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Timetable" />
        <EmptyState title="Loading the timetable…" />
      </div>
    );
  }

  const school = rawState ?? state;
  const editable = Boolean(version) && version?.status === "draft" && canEdit;
  const lessons = state.timetableLessons.filter((item) => item.versionId === version?.id);
  const context = contextFor(school, version?.branchId);

  const setConfigDays = (days: Weekday[]) => setConfigDraft({ days, duration: configForm.duration });
  const setDuration = (duration: string) => setConfigDraft({ days: configForm.days, duration });

  const dispatch: Dispatch = async (type, payload, label) => {
    try {
      const item = await enqueue({ type, payload });
      pending.current.set(item.id, label);
      return true;
    } catch {
      toast.error(`${label} could not be queued — nothing was lost, try again.`);
      return false;
    }
  };

  /** Validate first, then queue. Conflicts stay on screen instead of being
   * discovered later as an anonymous failed sync item. */
  const saveLessons = async (next: TimetableLesson[], label: string): Promise<boolean> => {
    if (!version) return false;
    const problems = validateTimetable(next, context);
    if (problems.length) {
      setPreviewConflicts(problems);
      toast.error(
        `Not saved — ${problems.length} clash${problems.length === 1 ? "" : "es"} to fix first: ${problems[0].message}`,
      );
      return false;
    }
    setPreviewConflicts([]);
    const ok = await dispatch("timetable.lessons.save", { versionId: version.id, lessons: next }, label);
    if (ok) toast.success(`${label}. It synchronizes automatically.`);
    return ok;
  };

  const generate = async () => {
    if (!version) return;
    if (!state.assignments.length) {
      toast.error("There are no teaching assignments yet — add them in Academics → Teaching first.");
      return;
    }
    const result = generateTimetable({
      schoolId: state.school.id,
      version,
      periods: school.periods,
      rooms: school.rooms,
      assignments: school.assignments,
      availability: school.teacherAvailability,
      classSizes: context.classSizes,
      existing: lessons,
      lessonDurationMinutes: context.lessonDurationMinutes,
      days: context.days,
      branchId: version.branchId,
    });
    setUnplaced(result.unplaced);
    if (!result.valid) {
      setPreviewConflicts(result.conflicts);
      setTab("clashes");
      toast.error(
        `Generated ${result.lessons.length} lesson(s), but ${result.conflicts.length} clash${result.conflicts.length === 1 ? "" : "es"} remain — nothing was saved.`,
      );
      return;
    }
    setPreviewConflicts([]);
    const ok = await saveLessons(result.lessons, "Generated timetable saved");
    if (ok) setTab("week");
  };

  const createDraft = async () => {
    const yearId =
      state.school.academicYearId ??
      state.academicYears.find((item) => item.isCurrent)?.id ??
      state.academicYears[0]?.id;
    if (!yearId) {
      toast.error("Add an academic year first (Academics → Calendar), then create a timetable draft.");
      return;
    }
    const ok = await dispatch(
      "timetable.version.create",
      {
        academicYearId: yearId,
        termId: state.school.termId,
        name: `Draft timetable ${kampalaDate()}`,
        branchId: branchFilter ?? undefined,
      },
      "New timetable draft",
    );
    if (ok) {
      setPinnedVersionId(null);
      setPreviewConflicts([]);
      setUnplaced([]);
      toast.success("Draft created. It opens here as soon as it synchronizes.");
    }
  };

  const publish = async () => {
    if (!version) return;
    const problems = validateTimetable(
      state.timetableLessons.filter((item) => item.versionId === version.id),
      context,
    );
    if (problems.length) {
      setPreviewConflicts(problems);
      setTab("clashes");
      toast.error(`Cannot publish while ${problems.length} clash${problems.length === 1 ? "" : "es"} remain.`);
      return;
    }
    const ok = await dispatch("timetable.version.publish", { versionId: version.id }, "Timetable published");
    if (ok) toast.success("Publishing the timetable. Published timetables are never overwritten.");
  };

  const removePeriod = async (period: Period) => {
    if (!window.confirm(`Remove "${period.name}"? Lessons already scheduled in it must be moved first.`)) return;
    await dispatch("timetable.period.remove", { periodId: period.id }, "Period removed");
  };

  const removeRoom = async (room: Room) => {
    if (!window.confirm(`Remove room "${room.name}"?`)) return;
    await dispatch("timetable.room.remove", { roomId: room.id }, "Room removed");
  };

  const saveConfig = async () => {
    if (!configForm.days.length) {
      toast.error("Choose at least one school day.");
      return;
    }
    const minutes = Number(configForm.duration);
    if (!Number.isInteger(minutes) || minutes < 10 || minutes > 240) {
      toast.error("A lesson must be a whole number of 10–240 minutes.");
      return;
    }
    const ok = await dispatch(
      "timetable.config",
      { days: configForm.days, lessonDurationMinutes: minutes },
      "Timetable settings",
    );
    if (ok) toast.success("School days and lesson length saved.");
  };

  // --- Week grid ----------------------------------------------------------

  const config = state.school.timetableConfig;
  const daysWithPeriods = [...new Set(state.periods.map((item) => item.day))];
  const days: Weekday[] = config?.days?.length
    ? config.days
    : daysWithPeriods.length
      ? WEEKDAYS.filter((day) => daysWithPeriods.includes(day))
      : WEEKDAYS;
  const visiblePeriods = state.periods.filter((item) => days.includes(item.day));
  const slots = [...new Set(visiblePeriods.map((item) => item.startsAt))].sort();
  const periodAt = new Map(visiblePeriods.map((item) => [`${item.day}|${item.startsAt}`, item]));
  const lessonsAt = new Map<string, TimetableLesson[]>();
  for (const lesson of lessons) {
    const key = `${lesson.day}|${lesson.periodId}`;
    lessonsAt.set(key, [...(lessonsAt.get(key) ?? []), lesson]);
  }
  const shownLessons = lessons.filter(
    (item) =>
      (!classFilter || item.classId === classFilter) && (!teacherFilter || item.teacherUserId === teacherFilter),
  );
  const shownIds = new Set(shownLessons.map((item) => item.id));

  const classOptions = [
    { value: "", label: "All classes" },
    ...sortedClasses(state.classes, state.educationLevels).map((item) => ({ value: item.id, label: item.name })),
  ];
  const teachersWithAssignments = [...new Set(state.assignments.map((item) => item.teacherUserId))];
  const teacherOptions = [
    { value: "", label: "All teachers" },
    ...teachersWithAssignments
      .map((id) => state.users.find((item) => item.id === id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((user) => ({ value: user.id, label: user.fullName })),
  ];

  const cellPeriod = cell ? state.periods.find((item) => item.id === cell.periodId) : null;

  const orderedPeriods = [...state.periods].sort(
    (a, b) =>
      WEEKDAYS.indexOf(a.day) - WEEKDAYS.indexOf(b.day) ||
      a.index - b.index ||
      a.startsAt.localeCompare(b.startsAt),
  );

  return (
    <div>
      <PageHeader
        title="Timetable"
        description="The school week: when each class is taught, by whom, and where — with clashes caught before anything is published."
      >
        {canEdit ? (
          <Button size="sm" variant="outline" onClick={() => void createDraft()}>
            <Plus /> New draft
          </Button>
        ) : null}
      </PageHeader>

      {timetableProblems.length > 0 && (
        <div className="mb-4 rounded-lg border border-purple-500/30 bg-purple-500/10 p-3.5 text-xs text-purple-800 dark:text-purple-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-purple-500/40 bg-purple-500/20 text-purple-700 dark:text-purple-300 font-medium">
              Reasoning Engine
            </Badge>
            <span>
              Detected <strong>{timetableProblems.length}</strong> timetable & teacher workload issue{timetableProblems.length === 1 ? "" : "s"} (clashes, overloads, or capacity limits).
            </span>
          </div>
          <a href="/reasoning" className="font-semibold underline hover:text-purple-900 dark:hover:text-purple-100">
            Analyze in Hub
          </a>
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="week">
            <CalendarDays /> Week
          </TabsTrigger>
          <TabsTrigger value="clashes">
            <AlertTriangle /> Clashes{conflicts.length + previewConflicts.length ? ` (${conflicts.length + previewConflicts.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="setup">Setup</TabsTrigger>
        </TabsList>

        <TabsContent value="week" className="mt-4 grid gap-4">
          {!versions.length ? (
            <EmptyState
              title="No timetable yet"
              hint={
                canEdit
                  ? "Create a draft version, add the day's periods in Setup, then generate the week from your teaching assignments."
                  : "The owner, Director of Studies or headteacher has not created a timetable draft yet."
              }
              action={
                canEdit ? (
                  <Button size="sm" onClick={() => void createDraft()}>
                    <Plus /> Create the first draft
                  </Button>
                ) : null
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 ring-1 ring-foreground/5">
                <div className="min-w-56">
                  <Label className="mb-1 block text-xs text-muted-foreground">Timetable version</Label>
                  <FormSelect
                    value={version?.id ?? ""}
                    onValueChange={(next) => {
                      setPinnedVersionId(next);
                      setPreviewConflicts([]);
                      setUnplaced([]);
                    }}
                    options={versions.map((item) => ({
                      value: item.id,
                      label: `${item.name} · ${item.status === "draft" ? "Draft" : "Published"}`,
                    }))}
                    placeholder="Choose a version…"
                  />
                </div>
                <div className="min-w-48">
                  <Label className="mb-1 block text-xs text-muted-foreground">Class</Label>
                  <FormSelect value={classFilter} onValueChange={setClassFilter} options={classOptions} />
                </div>
                <div className="min-w-48">
                  <Label className="mb-1 block text-xs text-muted-foreground">Teacher</Label>
                  <FormSelect value={teacherFilter} onValueChange={setTeacherFilter} options={teacherOptions} />
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {version ? (
                    <Badge variant={version.status === "draft" ? "secondary" : "default"}>
                      {version.status === "draft" ? "Draft — not in use" : "Published"}
                    </Badge>
                  ) : null}
                  {editable ? (
                    <>
                      <Button size="sm" variant="outline" onClick={() => void generate()}>
                        <Sparkles /> Generate the week
                      </Button>
                      <Button size="sm" onClick={() => void publish()} disabled={!lessons.length}>
                        <Wand2 /> Publish
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              {version && !canEdit ? (
                <p className="text-xs text-muted-foreground">
                  Read-only: only the school owner, the Director of Studies or the headteacher can change a timetable.
                </p>
              ) : null}
              {version && canEdit && version.status !== "draft" ? (
                <p className="text-xs text-muted-foreground">
                  This timetable is published, so it cannot be edited. Create a new draft to change it — published
                  timetables are never overwritten.
                </p>
              ) : null}

              {!visiblePeriods.length ? (
                <EmptyState
                  title="No periods defined yet"
                  hint="A period is one slot of the school day — 08:00–08:40, break, lunch. Add them in Setup so lessons have somewhere to sit."
                  action={
                    canEdit ? (
                      <Button size="sm" onClick={() => setTab("setup")}>
                        <Plus /> Set up the school day
                      </Button>
                    ) : null
                  }
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border bg-card p-2 ring-1 ring-foreground/5">
                  <table className="w-full min-w-[900px] border-separate border-spacing-0 text-xs">
                    <thead>
                      <tr>
                        <th className="w-28 border-b p-2 text-left text-xs font-semibold text-muted-foreground">
                          Time
                        </th>
                        {days.map((day) => (
                          <th
                            key={day}
                            className="border-b border-l p-2 text-left text-xs font-semibold text-muted-foreground"
                          >
                            {DAY_LABELS[day]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {slots.map((start) => {
                        const first = visiblePeriods.find((item) => item.startsAt === start);
                        return (
                          <tr key={start}>
                            <th className="border-b p-2 text-left align-top font-medium whitespace-nowrap text-foreground">
                              {start}
                              <span className="block text-[11px] font-normal text-muted-foreground">
                                → {first?.endsAt ?? ""}
                              </span>
                            </th>
                            {days.map((day) => {
                              const period = periodAt.get(`${day}|${start}`);
                              const cellLessons = period ? (lessonsAt.get(`${day}|${period.id}`) ?? []) : [];
                              const shown = cellLessons.filter((item) => shownIds.has(item.id));
                              return (
                                <td key={day} className="border-b border-l p-1 align-top">
                                  {!period ? (
                                    <span className="block py-3 text-center text-muted-foreground/50">—</span>
                                  ) : period.kind !== "lesson" ? (
                                    <span className="block rounded-md bg-muted/70 px-2 py-3 text-center text-[11px] text-muted-foreground">
                                      {period.name}
                                    </span>
                                  ) : shown.length === 0 ? (
                                    editable ? (
                                      <button
                                        type="button"
                                        onClick={() => setCell({ day, periodId: period.id })}
                                        className="w-full rounded-md border border-dashed px-2 py-3 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                      >
                                        <Plus className="mx-auto size-3.5" /> Add lesson
                                      </button>
                                    ) : (
                                      <span className="block px-2 py-3 text-center text-[11px] text-muted-foreground/60">
                                        Free
                                      </span>
                                    )
                                  ) : (
                                    <div className="grid gap-1">
                                      {shown.map((lesson) => {
                                        const subject = state.subjects.find((item) => item.id === lesson.subjectId);
                                        const schoolClass = state.classes.find((item) => item.id === lesson.classId);
                                        const stream = state.streams.find((item) => item.id === lesson.streamId);
                                        const teacher = state.users.find((item) => item.id === lesson.teacherUserId);
                                        const room = state.rooms.find((item) => item.id === lesson.roomId);
                                        const clash = clashIds.has(lesson.id);
                                        return (
                                          <button
                                            key={lesson.id}
                                            type="button"
                                            disabled={!editable}
                                            onClick={() => setCell({ day, periodId: period.id })}
                                            className={cn(
                                              "w-full rounded-md border p-1.5 text-left transition-colors",
                                              clash
                                                ? "border-destructive/60 bg-destructive/10"
                                                : "border-border bg-background hover:bg-accent",
                                              !editable && "cursor-default hover:bg-background",
                                            )}
                                          >
                                            <span className="block truncate font-semibold">
                                              {subject?.name ?? "Subject removed"}
                                            </span>
                                            <span className="block truncate text-[11px] text-muted-foreground">
                                              {schoolClass?.name ?? "Class"}
                                              {stream ? ` · ${stream.name}` : ""}
                                            </span>
                                            <span className="block truncate text-[11px] text-muted-foreground">
                                              {teacher?.fullName ?? "Teacher removed"}
                                            </span>
                                            {room ? (
                                              <span className="block truncate text-[10px] text-muted-foreground/80">
                                                {room.name}
                                              </span>
                                            ) : null}
                                            {lesson.status === "locked" ? (
                                              <span className="mt-0.5 block text-[10px] text-amber-600 dark:text-amber-400">
                                                locked
                                              </span>
                                            ) : null}
                                            {clash ? (
                                              <span className="mt-0.5 block text-[10px] text-destructive">clash</span>
                                            ) : null}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="clashes" className="mt-4 grid gap-4">
          {previewConflicts.length ? (
            <section className="rounded-xl border border-destructive/50 bg-destructive/5 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-destructive">
                    <AlertTriangle className="size-4" /> Changes not saved
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    The timetable on screen is still the last saved one. Fix these and try again.
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setPreviewConflicts([])}>
                  Dismiss
                </Button>
              </div>
              <ul className="mt-3 grid gap-2">
                {previewConflicts.map((conflict, index) => (
                  <li key={`${conflict.code}-${index}`} className="flex items-start gap-2 text-sm">
                    <Badge variant="destructive">{CONFLICT_LABELS[conflict.code]}</Badge>
                    <span>{conflict.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <Section title="Clashes in the saved timetable" hint="The same check the server runs before it stores or publishes anything.">
            {!conflicts.length ? (
              <EmptyState title="No clashes" hint="Every lesson has a teacher, a class, a period and a room that fit." />
            ) : (
              <ul className="grid gap-2">
                {conflicts.map((conflict, index) => (
                  <li key={`${conflict.code}-${index}`} className="flex items-start gap-2 text-sm">
                    <Badge variant="destructive">{CONFLICT_LABELS[conflict.code]}</Badge>
                    <span>{conflict.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {unplaced.length ? (
            <Section
              title="Could not be placed"
              hint="Assignments the generator had no free slot for. The week needs more periods, or fewer clashes."
            >
              <ul className="grid gap-2">
                {unplaced.map((item) => {
                  const schoolClass = state.classes.find((entry) => entry.id === item.classId);
                  const subject = state.subjects.find((entry) => entry.id === item.subjectId);
                  const teacher = state.users.find((entry) => entry.id === item.teacherUserId);
                  return (
                    <li key={item.assignmentId} className="text-sm">
                      <span className="font-medium">
                        {subject?.name ?? "Subject"} · {schoolClass?.name ?? "Class"}
                      </span>{" "}
                      <span className="text-muted-foreground">
                        ({teacher?.fullName ?? "Teacher"}) — {item.placed} of {item.wanted} periods a week placed.
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : null}
        </TabsContent>

        <TabsContent value="setup" className="mt-4 grid gap-4">
          <Section
            title="School days and lesson length"
            hint="Which weekdays the school runs, and how long one lesson period must be. Both are checked when a timetable is saved."
          >
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {WEEKDAYS.map((day) => (
                  <label key={day} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={configForm.days.includes(day)}
                      onCheckedChange={(checked) =>
                        setConfigDays(
                          checked
                            ? [...new Set([...configForm.days, day])]
                            : configForm.days.filter((item) => item !== day),
                        )
                      }
                    />
                    {DAY_LABELS[day]}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-40">
                  <Label className="mb-1 block text-xs text-muted-foreground">Lesson length (minutes)</Label>
                  <Input
                    type="number"
                    min={10}
                    max={240}
                    value={configForm.duration}
                    onChange={(event) => setDuration(event.target.value)}
                  />
                </div>
                <Button size="sm" onClick={() => void saveConfig()} disabled={!canEdit}>
                  Save settings
                </Button>
              </div>
            </div>
          </Section>

          <Section
            title="Periods"
            hint="One slot of the school day. Breaks, lunch and assembly are periods too, so the generator refuses to schedule lessons into them."
            action={
              canEdit ? (
                <Button size="sm" onClick={() => setPeriodDialog({ period: null })}>
                  <Plus /> Add period
                </Button>
              ) : null
            }
          >
            {!orderedPeriods.length ? (
              <EmptyState
                title="No periods yet"
                hint="Add the school day's slots, for example 08:00–08:40, 08:40–09:20, break, lunch."
                action={
                  canEdit ? (
                    <Button size="sm" onClick={() => setPeriodDialog({ period: null })}>
                      <Plus /> Add the first period
                    </Button>
                  ) : null
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Type</TableHead>
                    {canEdit ? <TableHead className="w-24">Actions</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orderedPeriods.map((period) => (
                    <TableRow key={period.id}>
                      <TableCell className="font-medium">{DAY_LABELS[period.day]}</TableCell>
                      <TableCell>{period.name}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {period.startsAt}–{period.endsAt}
                      </TableCell>
                      <TableCell>
                        <Badge variant={period.kind === "lesson" ? "secondary" : "outline"}>
                          {KIND_LABELS[period.kind]}
                        </Badge>
                      </TableCell>
                      {canEdit ? (
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setPeriodDialog({ period })}>
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Remove ${period.name}`}
                              onClick={() => void removePeriod(period)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>

          <Section
            title="Rooms"
            hint="Optional. A room is checked for double-booking and for seats large enough for the class."
            action={
              canEdit ? (
                <Button size="sm" onClick={() => setRoomDialog({ room: null })}>
                  <Plus /> Add room
                </Button>
              ) : null
            }
          >
            {!state.rooms.length ? (
              <EmptyState
                title="No rooms registered"
                hint="Rooms are optional — lessons without one simply show no room on the grid."
                action={
                  canEdit ? (
                    <Button size="sm" onClick={() => setRoomDialog({ room: null })}>
                      <Plus /> Add a room
                    </Button>
                  ) : null
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Room</TableHead>
                    <TableHead>Seats</TableHead>
                    <TableHead>Restriction</TableHead>
                    <TableHead>Status</TableHead>
                    {canEdit ? <TableHead className="w-24">Actions</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...state.rooms]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((room) => (
                      <TableRow key={room.id}>
                        <TableCell className="font-medium">{room.name}</TableCell>
                        <TableCell>{room.capacity ? room.capacity : "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{room.restriction || "—"}</TableCell>
                        <TableCell>
                          <Badge variant={room.active ? "secondary" : "outline"}>
                            {room.active ? "In use" : "Not in use"}
                          </Badge>
                        </TableCell>
                        {canEdit ? (
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <Button size="sm" variant="ghost" onClick={() => setRoomDialog({ room })}>
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Remove ${room.name}`}
                                onClick={() => void removeRoom(room)}
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </TabsContent>
      </Tabs>

      {cell && cellPeriod && version ? (
        <CellDialog
          day={cell.day}
          period={cellPeriod}
          lessons={lessons}
          versionId={version.id}
          branchId={version.branchId}
          state={state}
          editable={Boolean(editable)}
          onClose={() => setCell(null)}
          save={saveLessons}
        />
      ) : null}

      {periodDialog ? (
        <PeriodDialog
          period={periodDialog.period}
          dayCount={(day) => state.periods.filter((item) => item.day === day).length}
          branchId={branchFilter ?? undefined}
          onClose={() => setPeriodDialog(null)}
          dispatch={dispatch}
        />
      ) : null}

      {roomDialog ? (
        <RoomDialog
          room={roomDialog.room}
          branchId={branchFilter ?? undefined}
          onClose={() => setRoomDialog(null)}
          dispatch={dispatch}
        />
      ) : null}
    </div>
  );
}

function Section({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-4 text-card-foreground ring-1 ring-foreground/5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** One cell of the grid: what is already scheduled there, and the form to add
 * another lesson to it. */
function CellDialog({
  day,
  period,
  lessons,
  versionId,
  branchId,
  state,
  editable,
  onClose,
  save,
}: {
  day: Weekday;
  period: Period;
  lessons: TimetableLesson[];
  versionId: string;
  branchId?: string;
  state: ClientState;
  editable: boolean;
  onClose: () => void;
  save: (next: TimetableLesson[], label: string) => Promise<boolean>;
}) {
  const [assignmentId, setAssignmentId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [busy, setBusy] = useState(false);

  const inCell = lessons.filter((item) => item.day === day && item.periodId === period.id);
  const placedAssignments = new Set(inCell.map((item) => item.assignmentId).filter(Boolean));

  const className = (id: string) => state.classes.find((item) => item.id === id)?.name ?? "Class removed";
  const subjectName = (id: string) => state.subjects.find((item) => item.id === id)?.name ?? "Subject removed";
  const userName = (id: string) => state.users.find((item) => item.id === id)?.fullName ?? "Teacher removed";
  const roomName = (id?: string) => (id ? state.rooms.find((item) => item.id === id)?.name ?? "Room removed" : "");

  const assignmentOptions = state.assignments
    .filter((item) => !placedAssignments.has(item.id))
    .map((item) => ({
      value: item.id,
      label: `${className(item.classId)} — ${subjectName(item.subjectId)} · ${userName(item.teacherUserId)}`,
    }));

  const roomOptions = [
    { value: "", label: "No room" },
    ...state.rooms
      .filter((item) => item.active)
      .map((item) => ({ value: item.id, label: item.capacity ? `${item.name} (${item.capacity} seats)` : item.name })),
  ];

  const add = async () => {
    const assignment = state.assignments.find((item) => item.id === assignmentId);
    if (!assignment) {
      toast.error("Choose what to schedule in this slot.");
      return;
    }
    setBusy(true);
    const lesson: TimetableLesson = {
      id: createId("ttl"),
      schoolId: state.school.id,
      versionId,
      branchId,
      day,
      periodId: period.id,
      classId: assignment.classId,
      streamId: assignment.streamId,
      subjectId: assignment.subjectId,
      teacherUserId: assignment.teacherUserId,
      assignmentId: assignment.id,
      roomId: roomId || undefined,
      status: "draft",
      updatedAt: nowIso(),
    };
    const ok = await save([...lessons, lesson], "Lesson added");
    setBusy(false);
    if (ok) {
      setAssignmentId("");
      setRoomId("");
      onClose();
    }
  };

  const remove = async (lesson: TimetableLesson) => {
    if (!window.confirm("Remove this lesson from the timetable?")) return;
    setBusy(true);
    const ok = await save(
      lessons.filter((item) => item.id !== lesson.id),
      "Lesson removed",
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {DAY_LABELS[day]} · {period.name}
          </DialogTitle>
          <DialogDescription>
            {period.startsAt}–{period.endsAt} · {KIND_LABELS[period.kind]}. Everything in this slot must have a
            different class, teacher or room.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          {inCell.length ? (
            inCell.map((lesson) => (
              <div key={lesson.id} className="flex items-start justify-between gap-3 rounded-lg border p-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {subjectName(lesson.subjectId)} · {className(lesson.classId)}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {userName(lesson.teacherUserId)}
                    {lesson.roomId ? ` · ${roomName(lesson.roomId)}` : ""}
                    {lesson.status === "locked" ? " · locked" : ""}
                  </div>
                </div>
                {editable ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove(lesson)}>
                    <Trash2 />
                  </Button>
                ) : null}
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">Nothing is scheduled in this slot.</p>
          )}
        </div>

        {editable ? (
          <div className="grid gap-3 border-t pt-3">
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Add a lesson</Label>
              <FormSelect
                value={assignmentId}
                onValueChange={setAssignmentId}
                options={assignmentOptions}
                placeholder={assignmentOptions.length ? "Class — subject · teacher" : "No assignments available"}
              />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Room (optional)</Label>
              <FormSelect value={roomId} onValueChange={setRoomId} options={roomOptions} placeholder="No room" />
            </div>
            <Button size="sm" onClick={() => void add()} disabled={busy || !assignmentOptions.length}>
              <Plus /> Add to this slot
            </Button>
          </div>
        ) : null}

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PeriodDialog({
  period,
  dayCount,
  branchId,
  onClose,
  dispatch,
}: {
  period: Period | null;
  dayCount: (day: Weekday) => number;
  branchId?: string;
  onClose: () => void;
  dispatch: Dispatch;
}) {
  const [name, setName] = useState(period?.name ?? "");
  const [day, setDay] = useState<Weekday>(period?.day ?? "mon");
  const [startsAt, setStartsAt] = useState(period?.startsAt ?? "08:00");
  const [endsAt, setEndsAt] = useState(period?.endsAt ?? "08:40");
  const [kind, setKind] = useState<Period["kind"]>(period?.kind ?? "lesson");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startsAt) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endsAt)) {
      toast.error("Times must be in HH:MM format.");
      return;
    }
    setBusy(true);
    const ok = await dispatch(
      "timetable.period.upsert",
      {
        id: period?.id,
        name: name.trim() || "Period",
        day,
        startsAt,
        endsAt,
        kind,
        index: period?.index ?? dayCount(day) + 1,
        branchId,
      },
      "Period saved",
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{period ? "Edit period" : "Add a period"}</DialogTitle>
          <DialogDescription>
            One slot of the school day. Overlapping periods on the same day are refused.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs text-muted-foreground">Name</Label>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Period 1, Break, Assembly…"
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs text-muted-foreground">Day</Label>
            <FormSelect
              value={day}
              onValueChange={setDay}
              options={WEEKDAYS.map((item) => ({ value: item, label: DAY_LABELS[item] }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Starts</Label>
              <Input type="time" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Ends</Label>
              <Input type="time" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
            </div>
          </div>
          <div className="grid gap-1">
            <Label className="text-xs text-muted-foreground">Type</Label>
            <FormSelect
              value={kind}
              onValueChange={setKind}
              options={(["lesson", "break", "lunch", "assembly"] as Period["kind"][]).map((item) => ({
                value: item,
                label: KIND_LABELS[item],
              }))}
            />
          </div>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={busy}>
            {period ? "Save period" : "Add period"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RoomDialog({
  room,
  branchId,
  onClose,
  dispatch,
}: {
  room: Room | null;
  branchId?: string;
  onClose: () => void;
  dispatch: Dispatch;
}) {
  const [name, setName] = useState(room?.name ?? "");
  const [capacity, setCapacity] = useState(room?.capacity ? String(room.capacity) : "");
  const [restriction, setRestriction] = useState(room?.restriction ?? "");
  const [active, setActive] = useState(room ? room.active : true);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) {
      toast.error("Give the room a name.");
      return;
    }
    setBusy(true);
    const ok = await dispatch(
      "timetable.room.upsert",
      {
        id: room?.id,
        name: name.trim(),
        capacity: capacity.trim() === "" ? undefined : Number(capacity),
        restriction: restriction.trim() || undefined,
        active,
        branchId,
      },
      "Room saved",
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{room ? "Edit room" : "Add a room"}</DialogTitle>
          <DialogDescription>
            A room is optional, but a booked room is checked for double-booking and for enough seats.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs text-muted-foreground">Name</Label>
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Room 1, Lab, Hall…" />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs text-muted-foreground">Seats (optional)</Label>
            <Input
              type="number"
              min={1}
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              placeholder="40"
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs text-muted-foreground">Restriction (optional)</Label>
            <Input
              value={restriction}
              onChange={(event) => setRestriction(event.target.value)}
              placeholder="Science only, senior classes…"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={active} onCheckedChange={(checked) => setActive(Boolean(checked))} />
            In use
          </label>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void submit()} disabled={busy}>
            {room ? "Save room" : "Add room"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
