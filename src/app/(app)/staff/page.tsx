"use client";

/**
 * Staff accounts. Creation goes through the online-only /api/staff route
 * (it hashes a one-time temporary password server-side and shows it exactly
 * once), while deactivation flows through the offline mutation queue with a
 * required reason so access changes are audited.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, Trash2, UserCheck, UserMinus, UserPlus, Users } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { canManageStaff } from "@/lib/domain/permissions";
import { ROLES, STAFF_ROLES, type Role } from "@/lib/domain/types";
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

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  headteacher: "Headteacher",
  dos: "Director of Studies",
  teacher: "Teacher",
  bursar: "Bursar",
  cashier: "Cashier",
  secretary: "Secretary",
  student: "Student",
  guardian: "Guardian",
};

export default function StaffPage() {
  const { state, actor, enqueue } = useApp();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [deactivateFor, setDeactivateFor] = useState<string | null>(null);
  const [removeFor, setRemoveFor] = useState<string | null>(null);

  const canManage = canManageStaff(actor.role);

  const rows = useMemo(() => {
    if (!state) return [];
    return state.memberships
      .filter((item) => item.schoolId === state.school.id)
      .map((membership) => {
        const user = state.users.find((item) => item.id === membership.userId);
        return {
          membership,
          name: user?.fullName ?? "Unknown",
          email: user?.email ?? "—",
        };
      })
      .sort((a, b) => {
        const roleDelta = ROLES.indexOf(a.membership.role) - ROLES.indexOf(b.membership.role);
        return roleDelta !== 0 ? roleDelta : a.name.localeCompare(b.name);
      });
  }, [state]);

  const activeCount = rows.filter((row) => row.membership.active).length;

  const reactivate = async (membershipId: string) => {
    try {
      await enqueue({ type: "staff.reactivate", payload: { membershipId } });
      toast.success("Access restored (queued for synchronization).");
    } catch {
      toast.error("Could not queue the change. Try again.");
    }
  };

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Staff" />
        <EmptyState title="Loading staff accounts…" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Staff"
        description={`${activeCount} active account${activeCount === 1 ? "" : "s"} · ${rows.length} total`}
      >
        {canManage && (
          <Button size="sm" onClick={() => setInviteOpen(true)}>
            <UserPlus /> Create staff account
          </Button>
        )}
      </PageHeader>

      {!canManage ? (
        <EmptyState
          title="Staff management is restricted"
          hint="Only the school owner can create or deactivate staff accounts."
        />
      ) : rows.length === 0 ? (
        <EmptyState title="No staff yet" hint="Create the first account to invite a colleague." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const isSelf = row.membership.userId === actor.userId;
                return (
                  <TableRow key={row.membership.id}>
                    <TableCell className="font-medium">
                      {row.name}
                      {isSelf && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{row.email}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{ROLE_LABEL[row.membership.role]}</Badge>
                    </TableCell>
                    <TableCell>
                      {row.membership.active ? (
                        <Badge className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" variant="outline">
                          active
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          deactivated
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.membership.active ? (
                        !isSelf && (
                          <Button size="xs" variant="ghost" onClick={() => setDeactivateFor(row.membership.id)}>
                            <UserMinus /> Deactivate
                          </Button>
                        )
                      ) : (
                        <span className="inline-flex gap-1">
                          <Button size="xs" variant="ghost" onClick={() => void reactivate(row.membership.id)}>
                            <UserCheck /> Restore
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => setRemoveFor(row.membership.id)}>
                            <Trash2 /> Remove
                          </Button>
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {inviteOpen && <InviteDialog onClose={() => setInviteOpen(false)} />}
      {deactivateFor && (
        <DeactivateDialog membershipId={deactivateFor} onClose={() => setDeactivateFor(null)} />
      )}
      {removeFor && <RemoveDialog membershipId={removeFor} onClose={() => setRemoveFor(null)} />}
    </div>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const { refresh } = useApp();
  const [saving, setSaving] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [form, setForm] = useState({ fullName: "", email: "", role: "teacher" as Role });

  const submit = async () => {
    if (!form.fullName.trim() || !form.email.trim()) {
      toast.error("Name and email are required.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/staff", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = (await response.json()) as { error?: string; temporaryPassword?: string };
      if (!response.ok) {
        toast.error(data.error ?? "Could not create the account.");
        return;
      }
      setTemporaryPassword(data.temporaryPassword ?? null);
      await refresh();
      toast.success("Staff account created.");
    } catch {
      toast.error("Could not reach the server. Staff creation needs a connection.");
    } finally {
      setSaving(false);
    }
  };

  if (temporaryPassword) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Account created</DialogTitle>
            <DialogDescription>
              Share this temporary password securely — it is shown only once.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-3">
            <KeyRound className="size-4 text-muted-foreground" />
            <code className="flex-1 font-mono text-sm select-all">{temporaryPassword}</code>
            <Button size="xs" variant="outline" onClick={() => void navigator.clipboard?.writeText(temporaryPassword)}>
              Copy
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={onClose}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create staff account</DialogTitle>
          <DialogDescription>
            Requires a connection because the password is hashed on the server.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="staff-name">Full name</Label>
            <Input id="staff-name" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="staff-email">Email</Label>
            <Input id="staff-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label>Role</Label>
            <FormSelect
              value={form.role}
              onValueChange={(value) => setForm({ ...form, role: value as Role })}
              options={STAFF_ROLES.filter((role) => role !== "owner").map((role) => ({
                value: role,
                label: ROLE_LABEL[role],
              }))}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Users />} Create account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeactivateDialog({ membershipId, onClose }: { membershipId: string; onClose: () => void }) {
  const { enqueue } = useApp();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!reason.trim()) {
      toast.error("A reason is required when removing staff access.");
      return;
    }
    setSaving(true);
    try {
      await enqueue({
        type: "staff.deactivate",
        payload: { membershipId, reason: reason.trim() },
      });
      toast.success("Access removed (queued for synchronization).");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Deactivate staff access</DialogTitle>
          <DialogDescription>
            The reason is recorded in the audit log. This works offline and syncs later.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="deact-reason">Reason</Label>
          <Input
            id="deact-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. left the school"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <UserMinus />} Deactivate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({ membershipId, onClose }: { membershipId: string; onClose: () => void }) {
  const { enqueue } = useApp();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!reason.trim()) {
      toast.error("A reason is required when removing staff access.");
      return;
    }
    setSaving(true);
    try {
      await enqueue({
        type: "staff.remove",
        payload: { membershipId, reason: reason.trim() },
      });
      toast.success("Membership removed (queued for synchronization).");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove staff membership</DialogTitle>
          <DialogDescription>
            The person leaves this school entirely — they lose access immediately. Their account history and
            the audit trail are kept. Only deactivated memberships can be removed.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="remove-reason">Reason</Label>
          <Input
            id="remove-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. duplicate or leftover account"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Trash2 />} Remove membership
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
