"use client";

/**
 * Academic structure: years and terms, classes and streams, subjects,
 * teaching assignments and the configurable grading scale. Configuration is
 * limited to the owner and the Director of Studies — both in the UI and in
 * the server-side mutation engine.
 */

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Calendar, GraduationCap, BookOpen, UserCheck, Layers, Plus, Trash2 } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { canConfigureAcademic } from "@/lib/domain/permissions";
import { classLevelLabel, nextLevelWithin, sortedClasses } from "@/lib/domain/classes";
import { GRADING_PRESETS } from "@/lib/domain/grading";
import { UGANDAN_CLASS_SETS, classSeedsForSet, educationLevelForSet, missingClassesForSet } from "@/lib/domain/uganda";
import { validateSubjectCombinations } from "@/lib/domain/reasoning/combination-validator";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { GradingBand } from "@/lib/domain/types";

type Enqueue = (input: { type: string; payload: Record<string, unknown> }) => Promise<unknown>;

export default function AcademicPage() {
  const { state, actor, enqueue } = useApp();
  const canEdit = canConfigureAcademic(actor.role);
  const [dialog, setDialog] = useState<null | "year" | "term" | "class" | "stream" | "subject" | "assignment">(null);
  const [classSetOpen, setClassSetOpen] = useState(false);

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Academics" />
        <EmptyState title="Loading academic structure…" />
      </div>
    );
  }

  const orderedClasses = sortedClasses(state.classes, state.educationLevels);

  const save = async (type: string, payload: Record<string, unknown>) => {
    try {
      await enqueue({ type: "academic.upsert", payload });
      toast.success("Saved. It synchronizes automatically.");
      return true;
    } catch {
      toast.error("Could not save.");
      return false;
    }
  };

  const combinationFindings = validateSubjectCombinations(state);

  return (
    <div>
      <PageHeader
        title="Academics"
        description="Structure of the school: calendar, classes, subjects and who teaches what."
      >
        {canEdit && dialog === null ? (
          <Button size="sm" onClick={() => setDialog("year")}>
            <Plus /> Add item
          </Button>
        ) : null}
      </PageHeader>

      {combinationFindings.length > 0 && (
        <div className="mb-4 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3.5 text-xs text-blue-800 dark:text-blue-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-blue-500/40 bg-blue-500/20 text-blue-700 dark:text-blue-300 font-medium">
              Reasoning Engine
            </Badge>
            <span>
              Detected <strong>{combinationFindings.length}</strong> subject combination & registration issues (A-Level combinations / O-Level subject counts).
            </span>
          </div>
          <a href="/reasoning" className="font-semibold underline hover:text-blue-900 dark:hover:text-blue-100">
            Review in Hub
          </a>
        </div>
      )}

      <Tabs defaultValue="calendar">
        <TabsList>
          <TabsTrigger value="calendar">
            <Calendar /> Calendar
          </TabsTrigger>
          <TabsTrigger value="classes">
            <Layers /> Classes
          </TabsTrigger>
          <TabsTrigger value="subjects">
            <BookOpen /> Subjects
          </TabsTrigger>
          <TabsTrigger value="assignments">
            <UserCheck /> Teaching
          </TabsTrigger>
          <TabsTrigger value="grading">
            <GraduationCap /> Grading
          </TabsTrigger>
        </TabsList>

        <TabsContent value="calendar" className="mt-4 grid gap-4">
          <Section
            title="Academic years"
            action={
              canEdit ? (
                <Button size="sm" variant="outline" onClick={() => setDialog("year")}>
                  <Plus /> Add year
                </Button>
              ) : null
            }
          >
            {state.academicYears.length === 0 ? (
              <EmptyState title="No academic years yet" />
            ) : (
              <div className="grid gap-3">
                {state.academicYears.map((year) => (
                  <div key={year.id} className="rounded-xl border bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium">
                        {year.name}{" "}
                        {year.isCurrent ? <Badge className="ml-1">current</Badge> : null}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {year.startsOn} → {year.endsOn}
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {state.terms
                        .filter((term) => term.academicYearId === year.id)
                        .map((term) => (
                          <span
                            key={term.id}
                            className="rounded-lg border px-2 py-1 text-xs"
                          >
                            {term.name} · {term.startsOn} → {term.endsOn}
                            {term.isCurrent ? " · active" : ""}
                          </span>
                        ))}
                      {canEdit ? (
                        <button
                          type="button"
                          className="rounded-lg border border-dashed px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
                          onClick={() => setDialog("term")}
                        >
                          + term
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>
        </TabsContent>

        <TabsContent value="classes" className="mt-4 grid gap-4">
          <Section
            title="Classes and streams"
            action={
              canEdit ? (
                <>
                  <Button size="sm" variant="outline" onClick={() => setClassSetOpen(true)}>
                    <Plus /> Add class set
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setDialog("stream")}>
                    <Plus /> Add stream
                  </Button>
                  <Button size="sm" onClick={() => setDialog("class")}>
                    <Plus /> Add class
                  </Button>
                </>
              ) : null
            }
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Level</TableHead>
                  <TableHead>Streams</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orderedClasses.map((schoolClass) => (
                  <TableRow key={schoolClass.id}>
                    <TableCell className="font-medium">{schoolClass.name}</TableCell>
                    <TableCell>{classLevelLabel(schoolClass, state.educationLevels)}</TableCell>
                    <TableCell>
                      {state.streams
                        .filter((stream) => stream.classId === schoolClass.id)
                        .map((stream) => stream.name)
                        .join(", ") || "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={schoolClass.active ? "secondary" : "outline"}>
                        {schoolClass.active ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        </TabsContent>

        <TabsContent value="subjects" className="mt-4">
          <Section
            title="Subjects"
            action={
              canEdit ? (
                <Button size="sm" onClick={() => setDialog("subject")}>
                  <Plus /> Add subject
                </Button>
              ) : null
            }
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.subjects.map((subject) => (
                  <TableRow key={subject.id}>
                    <TableCell className="font-mono text-xs">{subject.code}</TableCell>
                    <TableCell className="font-medium">{subject.name}</TableCell>
                    <TableCell>
                      <Badge variant={subject.active ? "secondary" : "outline"}>
                        {subject.active ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        </TabsContent>

        <TabsContent value="assignments" className="mt-4">
          <Section
            title="Teaching assignments"
            action={
              canEdit ? (
                <Button size="sm" onClick={() => setDialog("assignment")}>
                  <Plus /> Assign teacher
                </Button>
              ) : null
            }
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Teacher</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Year</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.assignments.map((assignment) => {
                  const user = state.users.find((item) => item.id === assignment.teacherUserId);
                  const schoolClass = state.classes.find((item) => item.id === assignment.classId);
                  const subject = state.subjects.find((item) => item.id === assignment.subjectId);
                  const year = state.academicYears.find((item) => item.id === assignment.academicYearId);
                  return (
                    <TableRow key={assignment.id}>
                      <TableCell className="font-medium">{user?.fullName ?? "Unknown"}</TableCell>
                      <TableCell>{schoolClass?.name ?? "—"}</TableCell>
                      <TableCell>{subject?.name ?? "—"}</TableCell>
                      <TableCell>{year?.name ?? "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {state.assignments.length === 0 ? <EmptyState title="No teaching assignments yet" /> : null}
          </Section>
        </TabsContent>

        <TabsContent value="grading" className="mt-4">
          <GradingEditor canEdit={canEdit} enqueue={enqueue} />
        </TabsContent>
      </Tabs>

      <UpsertDialog kind={dialog} onClose={() => setDialog(null)} save={save} />
      {classSetOpen && <ClassSetDialog onClose={() => setClassSetOpen(false)} save={save} />}
    </div>
  );
}

function ClassSetDialog({
  onClose,
  save,
}: {
  onClose: () => void;
  save: (type: string, payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const { state } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  if (!state) return null;

  const create = async (setId: string) => {
    const set = UGANDAN_CLASS_SETS.find((item) => item.id === setId);
    if (!set) return;
    if (!educationLevelForSet(state.educationLevels, set)) {
      toast.error(`No education level with the code "${set.levelCode}" exists yet — add it first.`);
      return;
    }
    const missing = missingClassesForSet(state.classes, state.educationLevels, set);
    if (!missing.length) {
      toast.info(`${set.label} already exists.`);
      return;
    }
    setBusy(set.id);
    try {
      let created = 0;
      for (const seed of classSeedsForSet(state.educationLevels, set, missing)) {
        if (await save("academic.upsert", seed.payload)) created += 1;
      }
      toast.success(`${created} class${created === 1 ? "" : "es"} added.`);
      if (created) onClose();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a class set</DialogTitle>
          <DialogDescription>
            Ugandan suggestions. Classes that already exist are skipped, and every class can be renamed afterwards.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {UGANDAN_CLASS_SETS.map((set) => {
            const level = educationLevelForSet(state.educationLevels, set);
            const missing = missingClassesForSet(state.classes, state.educationLevels, set);
            return (
              <div key={set.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div>
                  <div className="text-sm font-medium">{set.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {level
                      ? missing.length
                        ? `${missing.length} to create · level ${level.name}`
                        : "Already set up"
                      : `Needs the ${set.levelCode} education level`}
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!level || !missing.length || busy !== null}
                  onClick={() => void create(set.id)}
                >
                  {busy === set.id ? "Adding…" : missing.length ? `Add ${missing.length}` : "Done"}
                </Button>
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action ? <div className="flex gap-2">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

function GradingEditor({ canEdit, enqueue }: { canEdit: boolean; enqueue: Enqueue }) {
  const { state } = useApp();
  const existing = state?.gradingScales[0];
  // Local edits overlay the server copy until saved; reset happens implicitly
  // when no local draft exists yet.
  const [draft, setDraft] = useState<{ name: string; bands: GradingBand[] } | null>(null);
  const effective = draft ?? {
    name: existing?.name ?? "School scale",
    bands: existing?.bands ?? [],
  };
  const { name, bands } = effective;
  const [busy, setBusy] = useState(false);

  const updateBand = (id: string, patch: Partial<GradingBand>) =>
    setDraft({
      name,
      bands: bands.map((band) => (band.id === id ? { ...band, ...patch } : band)),
    });

  const save = async () => {
    if (!bands.length) {
      toast.error("Add at least one band.");
      return;
    }
    setBusy(true);
    try {
      await enqueue({ type: "grading.save", payload: { name, bands: bands.map(({ id, label, min, max, remark }) => ({ id, label, min, max, remark })) } });
      toast.success("Grading scale saved.");
      setDraft(null);
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;

  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Grading scale</h2>
          <p className="text-xs text-muted-foreground">Scores are converted to bands by percentage. Used on report cards.</p>
        </div>
        {canEdit ? (
          <Button size="sm" variant="outline" onClick={() => void save()} disabled={busy}>
            Save scale
          </Button>
        ) : null}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {GRADING_PRESETS.map((preset) => (
          <Button
            key={preset.id}
            size="xs"
            variant="outline"
            disabled={!canEdit}
            onClick={() =>
              setDraft({
                name: preset.scale.name,
                bands: preset.scale.bands.map((band) => ({ ...band })),
              })
            }
          >
            {preset.label}
          </Button>
        ))}
      </div>
      <div className="mb-3 max-w-xs">
        <Label>Scale name</Label>
        <Input
          value={name}
          onChange={(event) => setDraft({ ...effective, name: event.target.value })}
          disabled={!canEdit}
        />
      </div>
      <div className="grid gap-2">
        {bands.map((band) => (
          <div key={band.id} className="grid grid-cols-[1fr_80px_80px_1fr_auto] items-center gap-2">
            <Input
              value={band.label}
              onChange={(event) => updateBand(band.id, { label: event.target.value })}
              disabled={!canEdit}
              aria-label="Band label"
            />
            <Input
              type="number"
              value={band.min}
              onChange={(event) => updateBand(band.id, { min: Number(event.target.value) })}
              disabled={!canEdit}
              aria-label="Minimum percent"
            />
            <Input
              type="number"
              value={band.max}
              onChange={(event) => updateBand(band.id, { max: Number(event.target.value) })}
              disabled={!canEdit}
              aria-label="Maximum percent"
            />
            <Input
              value={band.remark}
              onChange={(event) => updateBand(band.id, { remark: event.target.value })}
              disabled={!canEdit}
              aria-label="Remark"
            />
            {canEdit ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Remove band"
                onClick={() =>
                  setDraft({ ...effective, bands: bands.filter((item) => item.id !== band.id) })
                }
              >
                <Trash2 />
              </Button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      {canEdit ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() =>
            setDraft({
              ...effective,
              bands: [
                ...bands,
                { id: `bnd_${Date.now().toString(36)}`, label: "", min: 0, max: 0, remark: "" },
              ],
            })
          }
        >
          <Plus /> Add band
        </Button>
      ) : null}
    </section>
  );
}

function UpsertDialog({
  kind,
  onClose,
  save,
}: {
  kind: null | "year" | "term" | "class" | "stream" | "subject" | "assignment";
  onClose: () => void;
  save: (type: string, payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const { state } = useApp();
  const [form, setForm] = useState<Record<string, string>>({});
  const [isCurrent, setIsCurrent] = useState(false);
  if (!state || !kind) return null;
  const orderedClasses = sortedClasses(state.classes, state.educationLevels);
  const update = (key: string) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const labels: Record<string, string> = {
    year: "Add academic year",
    term: "Add term",
    class: "Add class",
    stream: "Add stream",
    subject: "Add subject",
    assignment: "Assign teacher",
  };

  const submit = async () => {
    const p = form;
    let ok = false;
    if (kind === "year") {
      if (!p.name || !p.startsOn || !p.endsOn) return toast.error("Name and dates are required.");
      ok = await save("academic.upsert", { kind: "year", id: p.id, name: p.name, startsOn: p.startsOn, endsOn: p.endsOn, isCurrent });
    } else if (kind === "term") {
      if (!p.name || !p.academicYearId || !p.startsOn || !p.endsOn) return toast.error("All term fields are required.");
      ok = await save("academic.upsert", { kind: "term", id: p.id, ...p, isCurrent });
    } else if (kind === "class") {
      if (!p.name) return toast.error("Class name is required.");
      const levelId = p.levelId || undefined;
      ok = await save("academic.upsert", {
        kind: "class",
        id: p.id,
        name: p.name,
        // An empty input used to become level 0 for every class, making two
        // classes collide; fall back to the next free stage in that level.
        level: Number(p.level) || nextLevelWithin(state.classes, state.educationLevels, levelId),
        levelId,
      });
    } else if (kind === "stream") {
      if (!p.name || !p.classId) return toast.error("Class and stream name are required.");
      ok = await save("academic.upsert", { kind: "stream", id: p.id, name: p.name, classId: p.classId });
    } else if (kind === "subject") {
      if (!p.name) return toast.error("Subject name is required.");
      ok = await save("academic.upsert", { kind: "subject", id: p.id, name: p.name, code: p.code ?? "" });
    } else if (kind === "assignment") {
      if (!p.teacherUserId || !p.classId || !p.subjectId) return toast.error("Teacher, class and subject are required.");
      ok = await save("academic.upsert", {
        kind: "assignment",
        id: p.id,
        teacherUserId: p.teacherUserId,
        classId: p.classId,
        streamId: p.streamId || undefined,
        subjectId: p.subjectId,
        academicYearId: p.academicYearId || state.school.academicYearId || "",
        termId: p.termId || state.school.termId || undefined,
      });
    }
    if (ok) {
      setForm({});
      setIsCurrent(false);
      onClose();
    }
  };

  const teachers = state.memberships
    .filter((item) => item.active && item.role === "teacher")
    .map((item) => ({ value: item.userId, label: state.users.find((user) => user.id === item.userId)?.fullName ?? item.userId }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels[kind]}</DialogTitle>
          <DialogDescription>Saved through the same authorization engine, online or offline.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {(kind === "year" || kind === "term" || kind === "class" || kind === "stream" || kind === "subject") && (
            <div className="grid gap-1.5">
              <Label>Name</Label>
              <Input value={form.name ?? ""} onChange={update("name")} autoFocus />
            </div>
          )}
          {kind === "year" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="grid gap-1.5">
                  <Label>Starts</Label>
                  <Input type="date" value={form.startsOn ?? ""} onChange={update("startsOn")} />
                </div>
                <div className="grid gap-1.5">
                  <Label>Ends</Label>
                  <Input type="date" value={form.endsOn ?? ""} onChange={update("endsOn")} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={isCurrent} onCheckedChange={(checked) => setIsCurrent(Boolean(checked))} />
                Mark as current academic year
              </label>
            </>
          )}
          {kind === "term" && (
            <>
              <div className="grid gap-1.5">
                <Label>Academic year</Label>
                <FormSelect
                  value={form.academicYearId ?? ""}
                  onValueChange={(value) => setForm((current) => ({ ...current, academicYearId: value }))}
                  options={state.academicYears.map((item) => ({ value: item.id, label: item.name }))}
                  placeholder="Select year…"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="grid gap-1.5">
                  <Label>Starts</Label>
                  <Input type="date" value={form.startsOn ?? ""} onChange={update("startsOn")} />
                </div>
                <div className="grid gap-1.5">
                  <Label>Ends</Label>
                  <Input type="date" value={form.endsOn ?? ""} onChange={update("endsOn")} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={isCurrent} onCheckedChange={(checked) => setIsCurrent(Boolean(checked))} />
                Mark as current term
              </label>
            </>
          )}
          {kind === "class" && (
            <>
              <div className="grid gap-1.5">
                <Label>Education level</Label>
                <FormSelect
                  value={form.levelId ?? ""}
                  onValueChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      levelId: value,
                      level: String(nextLevelWithin(state.classes, state.educationLevels, value || undefined)),
                    }))
                  }
                  options={state.educationLevels
                    .filter((item) => item.active)
                    .map((item) => ({ value: item.id, label: item.name }))}
                  placeholder={state.educationLevels.length ? "Select level…" : "No education levels configured"}
                  disabled={!state.educationLevels.length}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Stage number (7 for P.7)</Label>
                <Input
                  type="number"
                  min={1}
                  value={form.level ?? ""}
                  onChange={update("level")}
                  placeholder="Suggested from the level you chose"
                />
              </div>
            </>
          )}
          {kind === "stream" && (
            <div className="grid gap-1.5">
              <Label>Class</Label>
              <FormSelect
                value={form.classId ?? ""}
                onValueChange={(value) => setForm((current) => ({ ...current, classId: value }))}
                options={orderedClasses.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="Select class…"
              />
            </div>
          )}
          {kind === "subject" && (
            <div className="grid gap-1.5">
              <Label>Code</Label>
              <Input value={form.code ?? ""} onChange={update("code")} placeholder="MATH" />
            </div>
          )}
          {kind === "assignment" && (
            <>
              <div className="grid gap-1.5">
                <Label>Teacher</Label>
                <FormSelect
                  value={form.teacherUserId ?? ""}
                  onValueChange={(value) => setForm((current) => ({ ...current, teacherUserId: value }))}
                  options={teachers}
                  placeholder={teachers.length ? "Select teacher…" : "No teacher accounts yet"}
                  disabled={!teachers.length}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Class</Label>
                <FormSelect
                  value={form.classId ?? ""}
                  onValueChange={(value) => setForm((current) => ({ ...current, classId: value }))}
                  options={orderedClasses.map((item) => ({ value: item.id, label: item.name }))}
                  placeholder="Select class…"
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Subject</Label>
                <FormSelect
                  value={form.subjectId ?? ""}
                  onValueChange={(value) => setForm((current) => ({ ...current, subjectId: value }))}
                  options={state.subjects.map((item) => ({ value: item.id, label: item.name }))}
                  placeholder="Select subject…"
                />
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
