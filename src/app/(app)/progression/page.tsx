"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Info, Loader2 } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import type { ProgressionKind } from "@/lib/domain/types";
import { sortedClasses } from "@/lib/domain/classes";
import {
  PROGRESSION_KINDS,
  academicYearStatusOf,
  progressionGroups,
  type ProgressionRow,
} from "@/lib/domain/progression";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormSelect } from "@/components/shell/form-select";
import { EmptyState, PageHeader, StatCard } from "@/components/shell/page-header";
import { RoleGate } from "@/components/shell/role-gate";
import { Skeleton } from "@/components/ui/skeleton";

interface Edit {
  kind: ProgressionKind | "";
  toClassId?: string;
}

export default function ProgressionPage() {
  return (
    <RoleGate roles={["owner", "dos"]} title="Only the owner or Director of Studies can run promotion">
      <ProgressionScreen />
    </RoleGate>
  );
}

function ProgressionScreen() {
  const { state, actor, loading, refresh } = useApp();
  const [fromYearId, setFromYearId] = useState("");
  const [toYearId, setToYearId] = useState("");
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [allowUnresolved, setAllowUnresolved] = useState(false);
  const [closeFromYear, setCloseFromYear] = useState(true);
  const [setCurrent, setSetCurrent] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ promoted: number; repeated: number; completed: number; other: number } | null>(null);

  const years = useMemo(() => {
    if (!state) return [];
    return [...state.academicYears].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  }, [state]);

  const activeYears = years.filter((year) => academicYearStatusOf(year) !== "archived");
  const resolvedFrom = fromYearId || years.find((year) => year.isCurrent)?.id || years[0]?.id || "";
  const fromYear = years.find((year) => year.id === resolvedFrom);
  const candidates = activeYears.filter((year) => year.id !== resolvedFrom && (!fromYear || year.startsOn > fromYear.startsOn));
  const resolvedTo = toYearId || candidates[0]?.id || "";
  const toYear = years.find((year) => year.id === resolvedTo);

  const groups = useMemo(
    () => (state && resolvedFrom ? progressionGroups(state, resolvedFrom) : []),
    [state, resolvedFrom],
  );

  if (loading || !state) return <Skeleton className="h-64" />;

  if (state.academicYears.length === 0) {
    return (
      <EmptyState
        title="No academic years configured"
        hint="Promotion needs a year to close and a year to open. Create them on the Academic years screen first."
        action={
          <Link href="/academic-years" className="text-sm font-medium text-primary hover:underline">
            Go to academic years
          </Link>
        }
      />
    );
  }

  const classOptions = sortedClasses(
    state.classes.filter((item) => item.active),
    state.educationLevels,
  ).map((item) => ({ value: item.id, label: item.name }));

  const defaultEdit = (row: ProgressionRow): Edit => ({
    kind: row.suggestedKind,
    toClassId:
      row.suggestedKind === "promote" ? row.nextClass?.id : row.suggestedKind === "repeat" ? row.enrollment.classId : undefined,
  });
  const editFor = (row: ProgressionRow): Edit => edits[row.student.id] ?? defaultEdit(row);

  const rows = groups.flatMap((group) => group.rows);
  const pendingRows = rows.filter((row) => !row.alreadyApplied);
  const unresolved = pendingRows.filter((row) => !editFor(row).kind);
  const counts = pendingRows.reduce(
    (acc, row) => {
      const kind = editFor(row).kind;
      if (kind) acc[kind] += 1;
      return acc;
    },
    { promote: 0, repeat: 0, complete: 0, transfer: 0, withdraw: 0 } as Record<ProgressionKind, number>,
  );

  const setKind = (row: ProgressionRow, kind: ProgressionKind | "") => {
    setEdits((current) => ({
      ...current,
      [row.student.id]: {
        kind,
        toClassId:
          kind === "promote" ? row.nextClass?.id ?? row.enrollment.classId : kind === "repeat" ? row.enrollment.classId : undefined,
      },
    }));
    setDone(null);
  };

  const setTargetClass = (row: ProgressionRow, classId: string) => {
    const edit = editFor(row);
    setEdits((current) => ({ ...current, [row.student.id]: { ...edit, toClassId: classId } }));
  };

  const applySuggestions = () => {
    const next: Record<string, Edit> = {};
    for (const row of pendingRows) next[row.student.id] = defaultEdit(row);
    setEdits(next);
    setAllowUnresolved(false);
    toast.success(`${pendingRows.length} decision(s) set to the suggested outcome.`);
  };

  const submit = async () => {
    if (!fromYear || !toYear) {
      toast.error("Choose the year being closed and the year that follows it.");
      return;
    }
    const decisions = pendingRows
      .map((row) => {
        const edit = editFor(row);
        if (!edit.kind) return null;
        const toClassId = edit.kind === "promote" || edit.kind === "repeat" ? edit.toClassId : undefined;
        const toStreamId =
          toClassId && row.streamName
            ? state.streams.find(
                (item) =>
                  item.classId === toClassId && item.name.trim().toLowerCase() === row.streamName?.trim().toLowerCase(),
              )?.id
            : undefined;
        return { studentId: row.student.id, kind: edit.kind, toClassId, toStreamId };
      })
      .filter(
        (item): item is { studentId: string; kind: ProgressionKind; toClassId: string | undefined; toStreamId: string | undefined } =>
          Boolean(item),
      );

    setBusy(true);
    try {
      const response = await fetch("/api/progression", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fromYearId: fromYear.id,
          toYearId: toYear.id,
          decisions,
          allowUnresolved,
          closeFromYear,
          setToYearCurrent: setCurrent,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        toast.error(data.error ?? "Promotion was rejected.");
        return;
      }
      toast.success(`Promotion applied for ${decisions.length} student(s).`);
      setDone({
        promoted: counts.promote,
        repeated: counts.repeat,
        completed: counts.complete,
        other: counts.transfer + counts.withdraw,
      });
      setEdits({});
      setConfirmOpen(false);
      await refresh();
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  };

  const affected = pendingRows.length;

  return (
    <div>
      <PageHeader
        title="End-of-year promotion"
        description={`${actor.fullName.split(" ")[0]}, review every student before the roll-over. Nothing is written until you confirm.`}
      >
        <Button size="sm" variant="outline" onClick={applySuggestions} disabled={!pendingRows.length}>
          <CheckCircle2 /> Use suggested decisions
        </Button>
        <Button
          size="sm"
          onClick={() => setConfirmOpen(true)}
          disabled={!fromYear || !toYear || affected === 0 || (unresolved.length > 0 && !allowUnresolved)}
        >
          <ArrowUpRight /> Review and apply
        </Button>
      </PageHeader>

      {done ? (
        <Alert className="mb-4 border-emerald-500/40 bg-emerald-500/5">
          <CheckCircle2 className="size-4 text-emerald-600" />
          <AlertDescription>
            Promotion applied: {done.promoted} promoted, {done.repeated} repeating, {done.completed} completed,{" "}
            {done.other} transferred or withdrawn. Previous placements and all results are preserved.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Roll-over</CardTitle>
          <CardDescription>Choose the year being closed and the year that follows it</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Year being closed</span>
            <FormSelect
              value={resolvedFrom}
              onValueChange={(next) => {
                setFromYearId(next);
                setToYearId("");
                setEdits({});
              }}
              options={years.map((year) => ({
                value: year.id,
                label: `${year.name}${year.isCurrent ? " (current)" : ""} · ${academicYearStatusOf(year)}`,
              }))}
            />
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Year that follows</span>
            {candidates.length ? (
              <FormSelect
                value={resolvedTo}
                onValueChange={setToYearId}
                options={candidates.map((year) => ({ value: year.id, label: `${year.name} · starts ${year.startsOn}` }))}
              />
            ) : (
              <div className="rounded-lg border border-dashed p-2.5 text-sm text-muted-foreground">
                No later year exists.{" "}
                <Link href="/academic-years" className="font-medium text-primary hover:underline">
                  Create it first
                </Link>
                .
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students to decide" value={affected} hint="Active students in the closing year" />
        <StatCard label="Promoting" value={counts.promote} tone="positive" hint="Move to the next class" />
        <StatCard label="Repeating" value={counts.repeat} tone="info" hint="Same class in the new year" />
        <StatCard
          label="Completing / leaving"
          value={counts.complete + counts.transfer + counts.withdraw}
          tone="warning"
          hint="P.7, S.4, S.6 or leaving"
        />
      </div>

      {unresolved.length ? (
        <Alert className="mt-4 border-amber-500/40 bg-amber-500/5">
          <AlertTriangle className="size-4 text-amber-600" />
          <AlertDescription className="grid gap-2">
            <span>
              {unresolved.length} student(s) have no decision. Promotion will not run until each one is decided or you confirm
              they should stay in their current class.
            </span>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={allowUnresolved} onCheckedChange={(checked) => setAllowUnresolved(Boolean(checked))} />
              I have reviewed them — keep unresolved students in their current class
            </label>
          </AlertDescription>
        </Alert>
      ) : null}

      {groups.length === 0 ? (
        <EmptyState
          title="No students are enrolled in that year"
          hint="Register students and place them in a class first, or choose another year."
        />
      ) : (
        <div className="mt-4 grid gap-4">
          {groups.map((group) => (
            <Card key={group.classId}>
              <CardHeader>
                <CardTitle>{group.className}</CardTitle>
                <CardDescription>{group.rows.length} student(s)</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2">
                  {group.rows.map((row) => {
                    const edit = editFor(row);
                    const needsClass = edit.kind === "promote" || edit.kind === "repeat";
                    return (
                      <li key={row.student.id} className="rounded-xl border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {row.student.firstName} {row.student.lastName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {row.student.admissionNumber}
                              {row.streamName ? ` · ${row.streamName}` : ""}
                              {row.nextClass ? ` · next: ${row.nextClass.name}` : " · end of cycle"}
                            </p>
                          </div>
                          {row.alreadyApplied ? <Badge variant="secondary">already promoted</Badge> : null}
                        </div>
                        {row.alreadyApplied ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            This student already has an applied decision for {fromYear?.name ?? "this year"}.
                          </p>
                        ) : (
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <FormSelect
                              value={edit.kind}
                              onValueChange={(next) => setKind(row, next)}
                              options={[
                                ...PROGRESSION_KINDS.map((item) => ({ value: item.value, label: item.label })),
                                { value: "", label: "No decision yet" },
                              ]}
                              placeholder="No decision yet"
                              aria-label={`Decision for ${row.student.firstName}`}
                            />
                            {needsClass ? (
                              <FormSelect
                                value={edit.toClassId ?? ""}
                                onValueChange={(next) => setTargetClass(row, next)}
                                options={classOptions}
                                placeholder="Choose class"
                                aria-label={`Destination class for ${row.student.firstName}`}
                              />
                            ) : (
                              <p className="self-center text-xs text-muted-foreground">
                                {edit.kind === ""
                                  ? "Choose promote, repeat, complete, transfer or withdraw."
                                  : edit.kind === "complete"
                                    ? "Recorded as graduated; all results stay available."
                                    : edit.kind === "transfer"
                                      ? "Recorded as transferred; history is preserved."
                                      : "Recorded as inactive; history is preserved."}
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="size-4" /> What the roll-over does
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm text-muted-foreground">
          <p>• Every previous placement is ended, not deleted: class, stream and year history stays on the student&apos;s record.</p>
          <p>• Promoted and repeating students get a brand-new placement in the following year; their results are untouched.</p>
          <p>• Completing, transferring and withdrawing changes only the student&apos;s status.</p>
          <p>• Each decision is recorded with the administrator and time, and students with portal accounts are notified.</p>
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirm promotion</DialogTitle>
            <DialogDescription>
              {fromYear?.name} → {toYear?.name}. This writes a new class placement for every student below.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 text-sm">
            <Row label="Promoted" value={counts.promote} />
            <Row label="Repeating" value={counts.repeat} />
            <Row label="Completed a cycle" value={counts.complete} />
            <Row label="Transferred" value={counts.transfer} />
            <Row label="Withdrawn" value={counts.withdraw} />
            {unresolved.length ? <Row label="Staying in current class (unresolved)" value={unresolved.length} /> : null}
            <label className="mt-2 flex items-center gap-2">
              <Checkbox checked={closeFromYear} onCheckedChange={(checked) => setCloseFromYear(Boolean(checked))} />
              Close {fromYear?.name}
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={setCurrent} onCheckedChange={(checked) => setSetCurrent(Boolean(checked))} />
              Make {toYear?.name} the current academic year
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Apply promotion
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b py-1 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}
