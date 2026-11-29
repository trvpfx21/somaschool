"use client";

/**
 * Audit trail and synchronization conflicts. The audit log shows every
 * recorded action with actor and before/after snapshots (restricted roles
 * receive an empty list server-side). Conflicts raised by version checks are
 * reviewed here and dismissed through the conflict.resolve mutation, which is
 * itself audited.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, FileSearch, ShieldAlert } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { entityLabel, mutationLabel } from "@/lib/domain/labels";
import type { ConflictItem } from "@/lib/domain/types";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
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

export default function AuditPage() {
  const { state, actor, sync, retry, discardQueued } = useApp();
  const [resolveFor, setResolveFor] = useState<ConflictItem | null>(null);

  const canResolve = ["owner", "headteacher", "dos", "bursar"].includes(actor.role);

  const userName = (id: string) => {
    if (!state) return id;
    const user = state.users.find((item) => item.id === id);
    return user?.fullName ?? user?.email ?? id;
  };

  const logs = useMemo(() => {
    if (!state) return [];
    return [...state.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state]);

  const conflicts = useMemo(() => {
    if (!state) return [];
    return [...state.conflicts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state]);

  const queuedConflicts = sync.items.filter((item) => item.status === "conflict");

  const overrideRetry = async (id: string) => {
    await retry(id, { dropVersionCheck: true });
    toast.success("Retried without the version check — review the record afterwards.");
  };

  const discardItem = async (id: string) => {
    await discardQueued(id);
    toast.success("Item discarded.");
  };


  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Audit & conflicts" />
        <EmptyState title="Loading audit trail…" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Audit & conflicts"
        description={`${logs.length} audit entries · ${conflicts.length} unresolved conflict(s)`}
      />

      <Tabs defaultValue="conflicts">
        <TabsList className="mb-4">
          <TabsTrigger value="conflicts">
            Conflicts {conflicts.length > 0 && `(${conflicts.length})`}
          </TabsTrigger>
          <TabsTrigger value="log">Audit log</TabsTrigger>
          <TabsTrigger value="device">This device</TabsTrigger>
        </TabsList>

        <TabsContent value="conflicts">
          {conflicts.length === 0 ? (
            <EmptyState
              title="No unresolved conflicts"
              hint="When two devices edit the same record, the version check raises a conflict here instead of silently overwriting data."
            />
          ) : (
            <div className="grid gap-3">
              {conflicts.map((conflict) => (
                <div key={conflict.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" />
                      <span className="text-sm font-medium">
                        Conflict over {entityLabel(state, conflict.entityType, conflict.entityId)}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        Version conflict
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{conflict.message}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Raised {new Date(conflict.createdAt).toLocaleString("en-GB")} · mutation{" "}
                      <span className="font-mono">{conflict.mutationId}</span>
                    </p>
                  </div>
                  {canResolve && (
                    <Button size="sm" onClick={() => setResolveFor(conflict)}>
                      <CheckCircle2 /> Review & resolve
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="log">
          {logs.length === 0 ? (
            <EmptyState
              title="No audit entries"
              hint="The audit log is available to the owner, headteacher, Director of Studies and bursar."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.slice(0, 200).map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {new Date(log.createdAt).toLocaleString("en-GB")}
                      </TableCell>
                      <TableCell>{userName(log.actorUserId)}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">{mutationLabel(log.action)}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <span>{entityLabel(state, log.entityType, log.entityId)}</span>{" "}
                        <span className="font-mono text-[10px] text-muted-foreground">{log.entityId}</span>
                      </TableCell>
                      <TableCell className="max-w-[240px] truncate text-muted-foreground">
                        {typeof log.reason === "string" && log.reason ? log.reason : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {logs.length > 200 && (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  Showing the 200 most recent of {logs.length} entries.
                </p>
              )}
            </div>
          )}
        </TabsContent>

        <TabsContent value="device">
          {queuedConflicts.length === 0 ? (
            <EmptyState
              title="No conflicted items on this device"
              hint="Queued mutations that hit a version conflict appear here before they are resolved."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Change</TableHead>
                    <TableHead>What it was</TableHead>
                    <TableHead>Error</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {queuedConflicts.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        <span className="font-mono text-[10px]">{item.id}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">{mutationLabel(item.type)}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{item.error ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => void overrideRetry(item.id)}
                          >
                            Override & retry
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => void discardItem(item.id)}
                          >
                            Discard
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {resolveFor && (
        <ResolveDialog conflict={resolveFor} onClose={() => setResolveFor(null)} />
      )}
    </div>
  );
}

function ResolveDialog({ conflict, onClose }: { conflict: ConflictItem; onClose: () => void }) {
  const { enqueue } = useApp();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      await enqueue({
        type: "conflict.resolve",
        payload: { conflictId: conflict.id, note: note.trim() || undefined },
      });
      toast.success("Conflict marked as resolved.");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Resolve conflict</DialogTitle>
          <DialogDescription>
            {conflict.message} — confirm the current data is correct, or discard the queued
            mutation from the &quot;This device&quot; tab first.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <label htmlFor="conflict-note" className="text-sm font-medium">
            Resolution note (optional)
          </label>
          <textarea
            id="conflict-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            placeholder="e.g. Kept the newer device's values"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={saving}>
            <FileSearch /> Mark resolved
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
