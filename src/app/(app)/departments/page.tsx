"use client";

/**
 * Academic departments — configurable groupings of subjects and teachers with
 * a head, an optional branch/level scope, workload totals and a CSV report.
 *
 * Departments are deactivated, never deleted, so historical subject links and
 * teacher records keep resolving.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Layers, Pencil, Plus, Power } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { canManageDepartments } from "@/lib/domain/permissions";
import { csvDownload } from "@/lib/domain/reporting";
import { PageHeader, EmptyState, StatCard } from "@/components/shell/page-header";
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
import type { Department } from "@/lib/domain/types";

export default function DepartmentsPage() {
  const { state, actor, enqueue } = useApp();
  const canEdit = canManageDepartments(actor.role);
  const [editing, setEditing] = useState<Department | "new" | null>(null);

  const rows = useMemo(() => {
    if (!state) return [];
    return state.departments.map((department) => {
      const subjects = state.subjects.filter((item) => item.departmentId === department.id);
      const subjectIds = new Set(subjects.map((item) => item.id));
      const assignments = state.assignments.filter(
        (item) =>
          (!item.status || item.status === "active") &&
          (item.departmentId === department.id || subjectIds.has(item.subjectId)),
      );
      const teachers = new Set(assignments.map((item) => item.teacherUserId));
      const periods = assignments.reduce((sum, item) => sum + (item.periodsPerWeek ?? 0), 0);
      const head = state.users.find((item) => item.id === department.headUserId);
      const headProfile = state.staffProfiles.find((item) => item.userId === department.headUserId);
      const members = state.staffProfiles.filter((item) => item.departmentId === department.id);
      return {
        department,
        subjects,
        assignments,
        teacherCount: teachers.size,
        periods,
        headLabel: head ? head.fullName : undefined,
        headNumber: headProfile?.employeeNumber,
        members,
        branch: state.branches.find((item) => item.id === department.branchId)?.name,
        level: state.educationLevels.find((item) => item.id === department.levelId)?.name,
      };
    });
  }, [state]);

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Departments" />
        <EmptyState title="Loading departments…" />
      </div>
    );
  }

  const save = async (payload: Record<string, unknown>) => {
    try {
      await enqueue({ type: "academic.upsert", payload: { kind: "department", ...payload } });
      toast.success("Department saved.");
      return true;
    } catch {
      toast.error("Could not save the department.");
      return false;
    }
  };

  const totals = rows.reduce(
    (sum, row) => ({
      subjects: sum.subjects + row.subjects.length,
      teachers: sum.teachers + row.teacherCount,
      periods: sum.periods + row.periods,
    }),
    { subjects: 0, teachers: 0, periods: 0 },
  );
  const unassignedSubjects = state.subjects.filter((item) => !item.departmentId);

  const exportReport = () =>
    csvDownload(
      "departments.csv",
      rows.map((row) => ({
        department: row.department.name,
        code: row.department.code,
        status: row.department.active ? "active" : "inactive",
        branch: row.branch ?? "School-wide",
        level: row.level ?? "—",
        head: row.headLabel ?? "—",
        subjects: row.subjects.length,
        teachers: row.teacherCount,
        periods_per_week: row.periods,
      })),
    );

  return (
    <div>
      <PageHeader
        title="Departments"
        description="Group subjects and teaching staff. Deactivating a department keeps every historical record intact."
      >
        {canEdit ? (
          <Button variant="outline" size="sm" onClick={exportReport} disabled={!rows.length}>
            Export CSV
          </Button>
        ) : null}
        {canEdit ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> Add department
          </Button>
        ) : null}
      </PageHeader>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard label="Departments" value={rows.length} hint={`${rows.filter((row) => row.department.active).length} active`} />
        <StatCard label="Subjects grouped" value={totals.subjects} hint={`${unassignedSubjects.length} not yet assigned`} />
        <StatCard label="Periods per week" value={totals.periods} hint="Across active assignments" />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No departments yet"
          hint="Typical departments: Mathematics, Sciences, Languages, Humanities, ICT, Primary Education."
          action={
            canEdit ? (
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus /> Create the first department
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Department</TableHead>
                <TableHead>Head</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead className="text-right">Subjects</TableHead>
                <TableHead className="text-right">Teachers</TableHead>
                <TableHead className="text-right">Periods/week</TableHead>
                <TableHead>Status</TableHead>
                {canEdit ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.department.id}>
                  <TableCell>
                    <span className="flex items-center gap-2 font-medium">
                      <Layers className="size-4 text-muted-foreground" />
                      {row.department.name}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">{row.department.code}</span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {row.headLabel ?? "—"}
                    {row.headNumber ? (
                      <span className="block font-mono text-xs text-muted-foreground">{row.headNumber}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {[row.branch, row.level].filter(Boolean).join(" · ") || "School-wide"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.subjects.length}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.teacherCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.periods}</TableCell>
                  <TableCell>
                    <Badge variant={row.department.active ? "secondary" : "outline"}>
                      {row.department.active ? "active" : "inactive"}
                    </Badge>
                  </TableCell>
                  {canEdit ? (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${row.department.name}`}
                          onClick={() => setEditing(row.department)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={row.department.active ? "Deactivate" : "Activate"}
                          onClick={() =>
                            void save({
                              id: row.department.id,
                              name: row.department.name,
                              code: row.department.code,
                              headUserId: row.department.headUserId,
                              branchId: row.department.branchId,
                              levelId: row.department.levelId,
                              active: !row.department.active,
                            })
                          }
                        >
                          <Power />
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <section className="mt-5 rounded-xl border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Subjects without a department</h2>
            <p className="text-xs text-muted-foreground">Assign them on the Academics page so workload reports are complete.</p>
          </div>
          <Badge variant="outline">{unassignedSubjects.length}</Badge>
        </div>
        {unassignedSubjects.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every subject belongs to a department.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {unassignedSubjects.map((subject) => (
              <span key={subject.id} className="rounded-lg border px-2 py-1 text-xs">
                {subject.code} — {subject.name}
              </span>
            ))}
          </div>
        )}
      </section>

      <DepartmentDialog department={editing} onClose={() => setEditing(null)} save={save} />
    </div>
  );
}

function DepartmentDialog({
  department,
  onClose,
  save,
}: {
  department: Department | "new" | null;
  onClose: () => void;
  save: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const { state, branchFilter } = useApp();
  const isNew = department === "new";
  const existing = department && department !== "new" ? department : null;
  const [form, setForm] = useState({
    name: existing?.name ?? "",
    code: existing?.code ?? "",
    headUserId: existing?.headUserId ?? "",
    branchId: existing?.branchId ?? "",
    levelId: existing?.levelId ?? "",
  });
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = department ? (isNew ? "new" : department.id) : null;
  if (key !== lastKey) {
    setLastKey(key);
    setForm({
      name: existing?.name ?? "",
      code: existing?.code ?? "",
      headUserId: existing?.headUserId ?? "",
      branchId: existing?.branchId ?? "",
      levelId: existing?.levelId ?? "",
    });
  }

  if (!department || !state) return null;

  const staffOptions = state.memberships
    .filter((item) => item.active && ["owner", "headteacher", "dos", "teacher"].includes(item.role))
    .map((item) => ({
      value: item.userId,
      label: state.users.find((user) => user.id === item.userId)?.fullName ?? item.userId,
    }));

  const submit = async () => {
    if (!form.name.trim()) return toast.error("Department name is required.");
    const code = form.code.trim().toUpperCase();
    if (!/^[A-Z0-9&-]{2,12}$/.test(code)) {
      return toast.error("Use 2–12 letters, digits, '&' or '-' for the code.");
    }
    const ok = await save({
      id: existing?.id,
      name: form.name.trim(),
      code,
      headUserId: form.headUserId || undefined,
      branchId: form.branchId || existing?.branchId || branchFilter || undefined,
      levelId: form.levelId || undefined,
      active: existing ? existing.active : true,
    });
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNew ? "Add department" : `Edit ${existing?.name ?? "department"}`}</DialogTitle>
          <DialogDescription>
            The head is recorded in the audit trail when changed. Departments are never deleted — only deactivated.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Name</Label>
            <Input
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              placeholder="Sciences"
              autoFocus
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Code</Label>
            <Input
              value={form.code}
              onChange={(event) =>
                setForm((current) => ({ ...current, code: event.target.value.toUpperCase().replace(/[^A-Z0-9&-]/g, "") }))
              }
              placeholder="SCI"
              maxLength={12}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Head of department</Label>
            <FormSelect
              value={form.headUserId}
              onValueChange={(value) => setForm((current) => ({ ...current, headUserId: value }))}
              options={staffOptions}
              placeholder="Not assigned"
              disabled={!staffOptions.length}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Branch</Label>
              <FormSelect
                value={form.branchId}
                onValueChange={(value) => setForm((current) => ({ ...current, branchId: value }))}
                options={state.branches.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="School-wide"
                disabled={!state.branches.length}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Education level</Label>
              <FormSelect
                value={form.levelId}
                onValueChange={(value) => setForm((current) => ({ ...current, levelId: value }))}
                options={state.educationLevels.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="All levels"
                disabled={!state.educationLevels.length}
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()}>Save department</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
