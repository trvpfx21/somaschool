"use client";

/**
 * Branches (campuses) of the school.
 *
 * Owner-only administration: create, edit, activate/deactivate, per-branch
 * statistics with a school-wide comparison, and which staff may access which
 * branch. Every mutation runs through the shared authorization engine, and the
 * branch access written here is what `publicState` enforces on the server.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Building2, Pencil, Plus, Power, Users } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { canManageBranches, canManageStaff, ROLE_LABELS } from "@/lib/domain/permissions";
import { PageHeader, EmptyState, StatCard } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Branch, Membership } from "@/lib/domain/types";

interface BranchStats {
  students: number;
  staff: number;
  classes: number;
  assignments: number;
}

export default function BranchesPage() {
  const { state, actor, enqueue } = useApp();
  const canEdit = canManageBranches(actor.role);
  const [editing, setEditing] = useState<Branch | "new" | null>(null);
  const [assigning, setAssigning] = useState<Membership | null>(null);

  const statsByBranch = useMemo(() => {
    const map = new Map<string, BranchStats>();
    if (!state) return map;
    const blank = (): BranchStats => ({ students: 0, staff: 0, classes: 0, assignments: 0 });
    for (const branch of state.branches) map.set(branch.id, blank());
    for (const student of state.students) {
      if (!student.branchId) continue;
      const entry = map.get(student.branchId);
      if (entry) entry.students += 1;
    }
    for (const schoolClass of state.classes) {
      if (!schoolClass.branchId) continue;
      const entry = map.get(schoolClass.branchId);
      if (entry) entry.classes += 1;
    }
    for (const assignment of state.assignments) {
      if (!assignment.branchId) continue;
      const entry = map.get(assignment.branchId);
      if (entry) entry.assignments += 1;
    }
    for (const membership of state.memberships) {
      if (!membership.active) continue;
      const targets = membership.branchIds?.length ? membership.branchIds : state.branches.map((item) => item.id);
      for (const id of targets) {
        const entry = map.get(id);
        if (entry) entry.staff += 1;
      }
    }
    return map;
  }, [state]);

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Branches" />
        <EmptyState title="Loading branches…" />
      </div>
    );
  }

  const schoolTotals: BranchStats = state.branches.reduce<BranchStats>(
    (sum, branch) => {
      const entry = statsByBranch.get(branch.id);
      if (!entry) return sum;
      return {
        students: sum.students + entry.students,
        staff: sum.staff + entry.staff,
        classes: sum.classes + entry.classes,
        assignments: sum.assignments + entry.assignments,
      };
    },
    { students: 0, staff: 0, classes: 0, assignments: 0 },
  );

  const save = async (payload: Record<string, unknown>) => {
    try {
      await enqueue({ type: "academic.upsert", payload: { kind: "branch", ...payload } });
      toast.success("Branch saved. It synchronizes automatically.");
      return true;
    } catch {
      toast.error("Could not save the branch.");
      return false;
    }
  };

  const toggleActive = async (branch: Branch) => {
    if (branch.isMain) {
      toast.error("The main campus always stays active — branch history hangs off it.");
      return;
    }
    if (!branch.active && state.branches.filter((item) => item.active).length <= 1) {
      toast.error("At least one branch must stay active.");
      return;
    }
    const ok = await save({ id: branch.id, name: branch.name, shortcode: branch.shortcode, active: !branch.active });
    if (ok) toast.success(branch.active ? "Branch deactivated — its records are preserved." : "Branch activated.");
  };

  const staffRows = state.memberships
    .filter((item) => item.active)
    .map((membership) => ({
      membership,
      user: state.users.find((item) => item.id === membership.userId),
    }))
    .filter((row) => row.user)
    .sort((a, b) => (a.user!.fullName || "").localeCompare(b.user!.fullName || ""));

  return (
    <div>
      <PageHeader
        title="Branches"
        description="Campuses of this school. Staff, students, classes and timetable entries belong to a branch; the switcher in the header filters the whole app."
      >
        {canEdit ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> Add branch
          </Button>
        ) : null}
      </PageHeader>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Whole school — students" value={schoolTotals.students} hint={`${state.branches.length} branch(es)`} />
        <StatCard label="Whole school — staff" value={schoolTotals.staff} hint="Active memberships" />
        <StatCard label="Whole school — classes" value={schoolTotals.classes} />
        <StatCard label="Whole school — assignments" value={schoolTotals.assignments} hint="Active teaching assignments" />
      </div>

      <section className="rounded-xl border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Branch comparison</h2>
        </div>
        {state.branches.length === 0 ? (
          <EmptyState title="No branches yet" hint="Add a campus to start tracking staff and students per branch." />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead>Shortcode</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  <TableHead className="text-right">Staff</TableHead>
                  <TableHead className="text-right">Classes</TableHead>
                  <TableHead className="text-right">Assignments</TableHead>
                  <TableHead>Status</TableHead>
                  {canEdit ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.branches.map((branch) => {
                  const entry = statsByBranch.get(branch.id) ?? { students: 0, staff: 0, classes: 0, assignments: 0 };
                  return (
                    <TableRow key={branch.id}>
                      <TableCell className="font-medium">
                        <span className="flex items-center gap-2">
                          <Building2 className="size-4 text-muted-foreground" />
                          {branch.name}
                          {branch.isMain ? <Badge variant="secondary">main</Badge> : null}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {branch.address ?? "No address recorded"}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{branch.shortcode}</TableCell>
                      <TableCell className="text-right tabular-nums">{entry.students}</TableCell>
                      <TableCell className="text-right tabular-nums">{entry.staff}</TableCell>
                      <TableCell className="text-right tabular-nums">{entry.classes}</TableCell>
                      <TableCell className="text-right tabular-nums">{entry.assignments}</TableCell>
                      <TableCell>
                        <Badge variant={branch.active ? "secondary" : "outline"}>
                          {branch.active ? "active" : "inactive"}
                        </Badge>
                      </TableCell>
                      {canEdit ? (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${branch.name}`} onClick={() => setEditing(branch)}>
                              <Pencil />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={branch.active ? `Deactivate ${branch.name}` : `Activate ${branch.name}`}
                              disabled={branch.isMain}
                              onClick={() => void toggleActive(branch)}
                            >
                              <Power />
                            </Button>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Deactivating a branch never deletes its students, staff history, marks or payments — it stops new work from
          being assigned to it.
        </p>
      </section>

      <section className="mt-5 rounded-xl border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Staff branch access</h2>
            <p className="text-xs text-muted-foreground">
              Which campuses each member may open. The server rejects any record outside these branches.
            </p>
          </div>
          <Badge variant="outline">
            <Users className="size-3" /> {staffRows.length}
          </Badge>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Branches</TableHead>
              {canEdit || canManageStaff(actor.role) ? <TableHead className="text-right">Change</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {staffRows.map(({ membership, user }) => {
              const names = membership.branchIds?.length
                ? state.branches
                    .filter((branch) => membership.branchIds!.includes(branch.id))
                    .map((branch) => branch.name)
                    .join(", ")
                : "All branches";
              return (
                <TableRow key={membership.id}>
                  <TableCell className="font-medium">{user!.fullName}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{ROLE_LABELS[membership.role]}</TableCell>
                  <TableCell className="text-sm">{names}</TableCell>
                  {canEdit || canManageStaff(actor.role) ? (
                    <TableCell className="text-right">
                      <Button variant="outline" size="xs" onClick={() => setAssigning(membership)}>
                        Edit access
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>

      <BranchDialog
        branch={editing}
        onClose={() => setEditing(null)}
        save={save}
      />
      <BranchAccessDialog
        membership={assigning}
        onClose={() => setAssigning(null)}
      />
    </div>
  );
}

function BranchDialog({
  branch,
  onClose,
  save,
}: {
  branch: Branch | "new" | null;
  onClose: () => void;
  save: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const isNew = branch === "new";
  const existing = branch && branch !== "new" ? branch : null;
  const [form, setForm] = useState({
    name: existing?.name ?? "",
    shortcode: existing?.shortcode ?? "",
    address: existing?.address ?? "",
    phone: existing?.phone ?? "",
    email: existing?.email ?? "",
  });
  // Reset local draft whenever a different branch is opened.
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = branch ? (isNew ? "new" : branch.id) : null;
  if (key !== lastKey) {
    setLastKey(key);
    setForm({
      name: existing?.name ?? "",
      shortcode: existing?.shortcode ?? "",
      address: existing?.address ?? "",
      phone: existing?.phone ?? "",
      email: existing?.email ?? "",
    });
  }

  if (!branch) return null;
  const update = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async () => {
    if (!form.name.trim()) return toast.error("Branch name is required.");
    if (!form.shortcode.trim()) return toast.error("A shortcode is required — it goes into registration numbers.");
    const ok = await save({
      id: existing?.id,
      name: form.name.trim(),
      shortcode: form.shortcode.trim().toUpperCase(),
      address: form.address.trim() || undefined,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      active: existing ? existing.active : true,
    });
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isNew ? "Add branch" : `Edit ${existing?.name ?? "branch"}`}</DialogTitle>
          <DialogDescription>
            The shortcode appears in generated student and teacher numbers, for example SMS-KLA-2026-0001.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Branch name</Label>
            <Input value={form.name} onChange={update("name")} placeholder="Branch A" autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label>Shortcode</Label>
            <Input
              value={form.shortcode}
              onChange={(event) =>
                setForm((current) => ({ ...current, shortcode: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))
              }
              placeholder="KLA"
              maxLength={8}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Address</Label>
            <Input value={form.address} onChange={update("address")} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Phone</Label>
              <Input value={form.phone} onChange={update("phone")} />
            </div>
            <div className="grid gap-1.5">
              <Label>Email</Label>
              <Input type="email" value={form.email} onChange={update("email")} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()}>Save branch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BranchAccessDialog({ membership, onClose }: { membership: Membership | null; onClose: () => void }) {
  const { state, enqueue } = useApp();
  const [selected, setSelected] = useState<string[]>(membership?.branchIds ?? []);
  const [all, setAll] = useState(!membership?.branchIds?.length);
  const [lastId, setLastId] = useState<string | null>(null);

  if (membership && membership.id !== lastId) {
    setLastId(membership.id);
    setSelected(membership.branchIds ?? []);
    setAll(!membership.branchIds?.length);
  }

  if (!membership || !state) return null;
  const user = state.users.find((item) => item.id === membership.userId);

  const submit = async () => {
    if (!all && !selected.length) return toast.error("Choose at least one branch.");
    try {
      await enqueue({
        type: "staff.assignBranches",
        payload: { membershipId: membership.id, branchIds: selected, allBranches: all },
      });
      toast.success("Branch access updated.");
      onClose();
    } catch {
      toast.error("Could not update branch access.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Branch access — {user?.fullName ?? "staff member"}</DialogTitle>
          <DialogDescription>
            Records outside the selected branches are never sent to this account, on any screen or export.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={all} onCheckedChange={(checked) => setAll(Boolean(checked))} />
            Every branch in the school
          </label>
          {!all
            ? state.branches.map((branch) => (
                <label key={branch.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={selected.includes(branch.id)}
                    onCheckedChange={(checked) =>
                      setSelected((current) =>
                        checked
                          ? [...new Set([...current, branch.id])]
                          : current.filter((item) => item !== branch.id),
                      )
                    }
                  />
                  {branch.name}
                  <span className="font-mono text-xs text-muted-foreground">{branch.shortcode}</span>
                </label>
              ))
            : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()}>Save access</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
