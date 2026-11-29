"use client";

/**
 * Student records: registration (works offline through the queue), CSV bulk
 * import, enrollment history that preserves past classes, and placement
 * changes that create a new enrollment instead of overwriting history.
 */

import { useMemo, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Camera, Search, Upload, UserPlus, History, ArrowRightLeft, CloudUpload, ImageOff } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { parseStudentCsv } from "@/lib/domain/csv";
import { shortcodeForBranch } from "@/lib/domain/branch";
import { sortedClasses } from "@/lib/domain/classes";
import { studentBalance, formatUgx } from "@/lib/domain/finance";
import { generateRegistrationNumber, numberingFor } from "@/lib/domain/numbering";
import { canManagePhotos, canRegisterStudents, canViewFinanceSummaries } from "@/lib/domain/permissions";
import { studentStatusLabel } from "@/lib/domain/labels";
import type { Student } from "@/lib/domain/types";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function StudentsPage() {
  const { state, actor, enqueue, sync } = useApp();
  const [query, setQuery] = useState("");
  const [registerOpen, setRegisterOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [historyFor, setHistoryFor] = useState<Student | null>(null);
  const [placeFor, setPlaceFor] = useState<Student | null>(null);
  const [photoFor, setPhotoFor] = useState<Student | null>(null);
  const [localRegistrations, setLocalRegistrations] = useState(0);

  const canRegister = canRegisterStudents(actor.role);
  const canPhoto = canManagePhotos(actor.role);
  const showBalance = canViewFinanceSummaries(actor.role) || actor.role === "cashier";

  const rows = useMemo(() => {
    if (!state) return [];
    const needle = query.trim().toLowerCase();
    return state.students
      .map((student) => {
        const enrollment = state.enrollments.find(
          (item) => item.id === student.currentEnrollmentId || (item.studentId === student.id && item.isCurrent),
        );
        const schoolClass = enrollment ? state.classes.find((item) => item.id === enrollment.classId) : undefined;
        const stream = enrollment?.streamId ? state.streams.find((item) => item.id === enrollment.streamId) : undefined;
        return {
          student,
          className: schoolClass ? (stream ? `${schoolClass.name} · ${stream.name}` : schoolClass.name) : "—",
          balance: showBalance ? studentBalance(state.charges, state.payments, student.id) : null,
        };
      })
      .filter((row) => {
        if (!needle) return true;
        const haystack = `${row.student.firstName} ${row.student.lastName} ${row.student.admissionNumber}`.toLowerCase();
        return haystack.includes(needle);
      })
      .sort((a, b) => `${a.student.lastName}${a.student.firstName}`.localeCompare(`${b.student.lastName}${b.student.firstName}`));
  }, [state, query, showBalance]);

  const queuedRegistrations = sync.items.filter((item) => item.type === "student.create").length;

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Students" />
        <EmptyState title="Loading student records…" hint="If you are offline, the last synchronized copy on this device will appear." />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Students" description={`${rows.length} of ${state.students.length} students shown`}>
        {canRegister && (
          <>
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <Upload /> Import CSV
            </Button>
            <Button size="sm" onClick={() => setRegisterOpen(true)}>
              <UserPlus /> Register student
            </Button>
          </>
        )}
      </PageHeader>

      {(queuedRegistrations > 0 || localRegistrations > 0) && (
        <Alert className="mb-4">
          <CloudUpload />
          <AlertDescription>
            {queuedRegistrations > 0
              ? `${queuedRegistrations} registration(s) are queued on this device and will upload when synchronization completes.`
              : `${localRegistrations} registration(s) queued in this session.`}
          </AlertDescription>
        </Alert>
      )}

      <div className="mb-3 flex items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 sm:max-w-sm">
        <Search className="size-4 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name or admission number…"
          className="h-7 border-0 px-0 shadow-none focus-visible:ring-0"
          aria-label="Search students"
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No students match"
          hint={canRegister ? "Register your first student or import a CSV file." : "No records for your assignments."}
          action={
            canRegister ? (
              <Button size="sm" onClick={() => setRegisterOpen(true)}>
                <UserPlus /> Register student
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Admission no.</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Photo</TableHead>
                <TableHead>Status</TableHead>
                {showBalance && <TableHead className="text-right">Balance</TableHead>}
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.student.id}>
                  <TableCell className="font-mono text-xs">{row.student.admissionNumber}</TableCell>
                  <TableCell className="font-medium">
                    {row.student.firstName} {row.student.lastName}
                  </TableCell>
                  <TableCell>{row.className}</TableCell>
                  <TableCell>
                    {row.student.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={row.student.photo.dataUrl}
                        alt=""
                        className="size-7 rounded-full object-cover ring-1 ring-border"
                      />
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="No photograph">
                        <ImageOff className="size-3.5" aria-hidden />
                        <span className="sr-only">No photograph</span>
                        <span aria-hidden>—</span>
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={row.student.status === "active" ? "secondary" : "outline"}>
                      {studentStatusLabel(row.student.status)}
                    </Badge>
                  </TableCell>
                  {showBalance && (
                    <TableCell className={`text-right ${row.balance && row.balance > 0 ? "text-red-600" : ""}`}>
                      {row.balance === null ? "—" : formatUgx(row.balance)}
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon-sm" aria-label="Enrollment history" onClick={() => setHistoryFor(row.student)}>
                        <History />
                      </Button>
                      {canRegister && (
                        <Button variant="ghost" size="icon-sm" aria-label="Change class" onClick={() => setPlaceFor(row.student)}>
                          <ArrowRightLeft />
                        </Button>
                      )}
                      {canPhoto && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={row.student.photo ? "Replace photograph" : "Upload photograph"}
                          onClick={() => setPhotoFor(row.student)}
                        >
                          <Camera />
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

      <RegisterDialog
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        onQueued={() => setLocalRegistrations((count) => count + 1)}
        enqueue={enqueue}
      />
      <ImportDialog open={importOpen} onOpenChange={setImportOpen} enqueue={enqueue} />
      <HistoryDialog student={historyFor} onOpenChange={(open) => !open && setHistoryFor(null)} />
      <PhotoDialog
        student={photoFor}
        onOpenChange={(open) => !open && setPhotoFor(null)}
        enqueue={enqueue}
      />
      <PlaceDialog
        student={placeFor}
        onOpenChange={(open) => !open && setPlaceFor(null)}
        enqueue={enqueue}
        onQueued={() => setLocalRegistrations((count) => count + 1)}
      />
    </div>
  );
}

type Enqueue = (input: { type: string; payload: Record<string, unknown>; requiresOnline?: boolean }) => Promise<unknown>;

function RegisterDialog({
  open,
  onOpenChange,
  onQueued,
  enqueue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onQueued: () => void;
  enqueue: Enqueue;
}) {
  const { state, rawState, branchFilter } = useApp();
  const [form, setForm] = useState({
    admissionNumber: "",
    firstName: "",
    lastName: "",
    gender: "",
    dateOfBirth: "",
    phone: "",
    address: "",
    classId: "",
    streamId: "",
    branchId: "",
    combinationId: "",
    guardianName: "",
    guardianRelationship: "Parent",
    guardianPhone: "",
  });
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const streams = state.streams.filter((item) => item.classId === form.classId);
  // Numbers are issued from the *whole* authorized school so the sequence
  // cannot repeat across branches; the switcher does not narrow it.
  const numberingSource = rawState ?? state;
  const defaultBranchId =
    branchFilter ?? (numberingSource.branches.length === 1 ? numberingSource.branches[0].id : "");
  const effectiveBranchId = form.branchId || defaultBranchId;
  const nextNumber = generateRegistrationNumber(numberingSource, "student", {
    branchShortcode: shortcodeForBranch(numberingSource, effectiveBranchId),
  });
  const numbering = numberingFor(numberingSource).student;
  const branchOptions = numberingSource.branches.map((item) => ({ value: item.id, label: item.name }));
  const combinationOptions = state.combinations
    .filter((item) => item.active)
    .map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }));

  const submit = async () => {
    if (!form.firstName.trim() || !form.lastName.trim()) {
      toast.error("First and last name are required.");
      return;
    }
    if (form.admissionNumber.trim() && numberingSource.students.some(
      (item) => item.admissionNumber.toUpperCase() === form.admissionNumber.trim().toUpperCase(),
    )) {
      toast.error("That admission number is already in use.");
      return;
    }
    setBusy(true);
    try {
      await enqueue({
        type: "student.create",
        payload: {
          ...form,
          // Blank means "assign the next number automatically" — the server
          // issues it under the same serialized store queue that guarantees
          // uniqueness.
          admissionNumber: form.admissionNumber.trim() || undefined,
          branchId: effectiveBranchId || undefined,
          combinationId: form.combinationId || undefined,
          classId: form.classId || undefined,
          streamId: form.streamId || undefined,
        },
      });
      toast.success("Registration saved. It will synchronize automatically.");
      onQueued();
      setForm((current) => ({
        ...current,
        admissionNumber: "",
        firstName: "",
        lastName: "",
        phone: "",
        address: "",
        guardianName: "",
        guardianPhone: "",
      }));
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Register student</DialogTitle>
          <DialogDescription>Works offline — the record queues locally and uploads when connected.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[65vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="adm">Admission number</Label>
            <Input
              id="adm"
              value={form.admissionNumber}
              onChange={update("admissionNumber")}
              placeholder={nextNumber}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              Leave blank to assign <span className="font-mono">{nextNumber}</span> automatically.
              {numbering.useYear || numbering.useBranchShortcode ? " Format is configurable in Settings." : ""}
            </p>
          </div>
          {branchOptions.length > 1 ? (
            <div className="grid gap-1.5">
              <Label>Branch</Label>
              <FormSelect
                value={effectiveBranchId}
                onValueChange={(value) => setForm((current) => ({ ...current, branchId: value }))}
                options={branchOptions}
                placeholder="School-wide"
              />
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="fn">First name *</Label>
            <Input id="fn" value={form.firstName} onChange={update("firstName")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ln">Last name *</Label>
            <Input id="ln" value={form.lastName} onChange={update("lastName")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="dob">Date of birth</Label>
            <Input id="dob" type="date" value={form.dateOfBirth} onChange={update("dateOfBirth")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ph">Phone</Label>
            <Input id="ph" value={form.phone} onChange={update("phone")} placeholder="07…" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="gender">Gender</Label>
            <FormSelect
              value={form.gender}
              onValueChange={(value) => setForm((current) => ({ ...current, gender: value }))}
              options={[
                { value: "female", label: "Female" },
                { value: "male", label: "Male" },
              ]}
              placeholder="Select…"
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="addr">Address</Label>
            <Input id="addr" value={form.address} onChange={update("address")} />
          </div>
          <div className="grid gap-1.5">
            <Label>Class</Label>
            <FormSelect
              value={form.classId}
              onValueChange={(value) => setForm((current) => ({ ...current, classId: value, streamId: "" }))}
              options={sortedClasses(state.classes, state.educationLevels)
                .filter((item) => item.active)
                .map((item) => ({ value: item.id, label: item.name }))}
              placeholder="No class yet"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Stream</Label>
            <FormSelect
              value={form.streamId}
              onValueChange={(value) => setForm((current) => ({ ...current, streamId: value }))}
              options={streams.map((item) => ({ value: item.id, label: item.name }))}
              placeholder="—"
              disabled={!streams.length}
            />
          </div>
          {combinationOptions.length ? (
            <div className="grid gap-1.5 sm:col-span-2">
              <Label>A-level combination</Label>
              <FormSelect
                value={form.combinationId}
                onValueChange={(value) => setForm((current) => ({ ...current, combinationId: value }))}
                options={combinationOptions}
                placeholder="Not applicable — subjects follow the combination once chosen"
              />
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label>Guardian name</Label>
            <Input value={form.guardianName} onChange={update("guardianName")} />
          </div>
          <div className="grid gap-1.5">
            <Label>Guardian phone</Label>
            <Input value={form.guardianPhone} onChange={update("guardianPhone")} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            <UserPlus /> Save student
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({
  open,
  onOpenChange,
  enqueue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  enqueue: Enqueue;
}) {
  const { state, branchFilter } = useApp();
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => (text.trim() ? parseStudentCsv(text) : null), [text]);
  if (!state) return null;

  const readFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ""));
    reader.readAsText(file);
  };

  const runImport = async () => {
    if (!parsed || !parsed.rows.length) {
      setErrors(["Nothing to import."]);
      return;
    }
    const defaultBranchId =
      branchFilter ?? (state.branches.length === 1 ? state.branches[0].id : "");
    setBusy(true);
    try {
      for (const row of parsed.rows) {
        const schoolClass = row.className
          ? state.classes.find((item) => item.name.toLowerCase() === row.className!.toLowerCase())
          : undefined;
        await enqueue({
          type: "student.create",
          payload: {
            // Blank means the server issues the next number in the sequence.
            admissionNumber: row.admissionNumber || undefined,
            firstName: row.firstName,
            lastName: row.lastName,
            gender: row.gender || undefined,
            classId: schoolClass?.id,
            branchId: schoolClass?.branchId ?? defaultBranchId ?? undefined,
            academicYearId: state.school.academicYearId,
            termId: state.school.termId,
          },
        });
      }
      toast.success(`${parsed.rows.length} student(s) queued for import.`);
      setText("");
      setErrors([]);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import students from CSV</DialogTitle>
          <DialogDescription>
            Required columns: firstName, lastName. Optional: admissionNumber (assigned automatically when blank),
            gender, class.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Input type="file" accept=".csv,text/csv" onChange={readFile} aria-label="Choose CSV file" />
          <textarea
            className="min-h-32 w-full rounded-lg border bg-transparent p-2.5 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            placeholder={"firstName,lastName,gender,class\nAlan,Okwir,male,P.7"}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label="CSV content"
          />
          {parsed && (
            <div className="text-sm">
              <p className="font-medium">{parsed.rows.length} valid row(s) detected.</p>
              {parsed.errors.length > 0 && (
                <ul className="mt-1 list-inside list-disc text-red-600">
                  {parsed.errors.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {errors.length > 0 && (
            <Alert variant="destructive">
              <AlertDescription>{errors.join(" ")}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void runImport()} disabled={busy || !parsed?.rows.length}>
            <Upload /> Import {parsed?.rows.length ?? 0} student(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ student, onOpenChange }: { student: Student | null; onOpenChange: (open: boolean) => void }) {
  const { state } = useApp();
  if (!state || !student) return null;
  const enrollments = state.enrollments
    .filter((item) => item.studentId === student.id)
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  return (
    <Dialog open={Boolean(student)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {student.firstName} {student.lastName} — enrollment history
          </DialogTitle>
          <DialogDescription>Past classes are preserved when placements change.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {enrollments.length === 0 && <p className="text-sm text-muted-foreground">No enrollment records yet.</p>}
          {enrollments.map((item) => {
            const schoolClass = state.classes.find((entry) => entry.id === item.classId);
            const year = state.academicYears.find((entry) => entry.id === item.academicYearId);
            const term = state.terms.find((entry) => entry.id === item.termId);
            return (
              <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm">
                <div>
                  <div className="font-medium">
                    {schoolClass?.name ?? "Unknown class"}
                    {item.isCurrent ? " (current)" : ""}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {year?.name ?? "—"}
                    {term ? ` · ${term.name}` : ""} · from {item.startsOn}
                  </div>
                </div>
                <Badge variant={item.isCurrent ? "default" : "outline"}>{item.isCurrent ? "current" : "archived"}</Badge>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PlaceDialog({
  student,
  onOpenChange,
  enqueue,
  onQueued,
}: {
  student: Student | null;
  onOpenChange: (open: boolean) => void;
  enqueue: Enqueue;
  onQueued: () => void;
}) {
  const { state } = useApp();
  const [classId, setClassId] = useState("");
  const [streamId, setStreamId] = useState("");
  const [combinationId, setCombinationId] = useState("");
  if (!state || !student) return null;
  const streams = state.streams.filter((item) => item.classId === classId);
  const combinationOptions = state.combinations
    .filter((item) => item.active)
    .map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }));
  const currentCombinationId = state.enrollments.find(
    (item) => item.id === student.currentEnrollmentId,
  )?.combinationId;

  const submit = async () => {
    if (!classId) {
      toast.error("Choose the new class.");
      return;
    }
    await enqueue({
      type: "student.place",
      payload: {
        studentId: student.id,
        classId,
        streamId: streamId || undefined,
        combinationId: combinationId || undefined,
        academicYearId: state.school.academicYearId,
        termId: state.school.termId,
      },
    });
    toast.success("Class change saved. Previous placement is kept in history.");
    onQueued();
    setClassId("");
    setStreamId("");
    setCombinationId("");
    onOpenChange(false);
  };

  return (
    <Dialog open={Boolean(student)} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Change class — {student.firstName} {student.lastName}
          </DialogTitle>
          <DialogDescription>A new enrollment is created; the old one is archived, not deleted.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>New class</Label>
            <FormSelect
              value={classId}
              onValueChange={(value) => {
                setClassId(value);
                setStreamId("");
              }}
              options={sortedClasses(state.classes, state.educationLevels)
                .filter((item) => item.active)
                .map((item) => ({ value: item.id, label: item.name }))}
              placeholder="Select class…"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Stream</Label>
            <FormSelect
              value={streamId}
              onValueChange={setStreamId}
              options={streams.map((item) => ({ value: item.id, label: item.name }))}
              placeholder="—"
              disabled={!streams.length}
            />
          </div>
          {combinationOptions.length ? (
            <div className="grid gap-1.5">
              <Label>A-level combination</Label>
              <FormSelect
                value={combinationId || currentCombinationId || ""}
                onValueChange={setCombinationId}
                options={combinationOptions}
                placeholder="Keep current / not applicable"
              />
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()}>
            <ArrowRightLeft /> Move student
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Optional photograph: registration and reports work exactly the same with
 * no image, and the bytes only ever live inside the authorized store. */
function PhotoDialog({
  student,
  onOpenChange,
  enqueue,
}: {
  student: Student | null;
  onOpenChange: (open: boolean) => void;
  enqueue: Enqueue;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  if (student && student.id !== lastId) {
    setLastId(student.id);
    setPreview(null);
    setError(null);
  }
  if (!student) return null;

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!PHOTO_TYPES.includes(file.type)) {
      setError("Use a JPEG, PNG, WebP or GIF image.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError("The image must be 2 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result ?? ""));
    reader.onerror = () => setError("That file could not be read.");
    reader.readAsDataURL(file);
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await enqueue({
        type: "photo.set",
        payload: { entityType: "student", entityId: student.id, photo: { dataUrl: preview } },
      });
      toast.success("Photograph queued for upload.");
      setPreview(null);
      onOpenChange(false);
    } catch {
      toast.error("Could not save the photograph.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await enqueue({ type: "photo.remove", payload: { entityType: "student", entityId: student.id } });
      toast.success("Photograph removed.");
      onOpenChange(false);
    } catch {
      toast.error("Could not remove the photograph.");
    } finally {
      setBusy(false);
    }
  };

  const shown = preview ?? student.photo?.dataUrl ?? null;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Photograph — {student.firstName} {student.lastName}
          </DialogTitle>
          <DialogDescription>
            Optional. JPEG, PNG, WebP or GIF up to 2 MB. Stored server-side behind the session check, never at a public
            URL.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex items-center gap-4">
            {shown ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shown} alt="" className="size-20 rounded-xl object-cover ring-1 ring-border" />
            ) : (
              <div className="grid size-20 place-items-center rounded-xl border border-dashed text-muted-foreground">
                <ImageOff className="size-5" />
              </div>
            )}
            <div className="text-xs text-muted-foreground">
              {student.photo ? (
                <>
                  Uploaded {new Date(student.photo.uploadedAt).toLocaleDateString()} ·{" "}
                  {Math.max(1, Math.round(student.photo.byteSize / 1024))} KB
                </>
              ) : (
                "No photograph on file — reports render without it."
              )}
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="photo-file">Choose image</Label>
            <Input id="photo-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={pick} />
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" onClick={() => void remove()} disabled={busy || !student.photo}>
            Remove
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={busy || !preview}>
              <Camera /> Save photo
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
