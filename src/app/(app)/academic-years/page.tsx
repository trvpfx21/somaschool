"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Archive, CalendarDays, CalendarPlus, CheckCircle2, Loader2, LockKeyhole, Pencil, RotateCcw } from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import type { AcademicYear, AcademicYearStatus, Term } from "@/lib/domain/types";
import { academicYearStatusLabel, academicYearStatusOf } from "@/lib/domain/progression";
import { ministryTermsFor } from "@/lib/domain/uganda";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, PageHeader } from "@/components/shell/page-header";
import { RoleGate } from "@/components/shell/role-gate";

export default function AcademicYearsPage() {
  return (
    <RoleGate roles={["owner", "dos", "headteacher"]} title="Only academic leadership can manage academic years">
      <AcademicYearsScreen />
    </RoleGate>
  );
}

function AcademicYearsScreen() {
  const { state, actor, loading, enqueue, refresh } = useApp();
  const [yearDialog, setYearDialog] = useState<{ year?: AcademicYear } | null>(null);
  const [termDialog, setTermDialog] = useState<{ yearId: string; term?: Term } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (loading || !state) return <Skeleton className="h-64" />;
  const canManage = actor.role === "owner" || actor.role === "dos";
  const years = [...state.academicYears].sort((a, b) => b.startsOn.localeCompare(a.startsOn));

  const changeStatus = async (year: AcademicYear, status: AcademicYearStatus) => {
    setBusy(year.id);
    try {
      await enqueue({ type: "year.status", payload: { yearId: year.id, status }, requiresOnline: true });
      toast.success(`${year.name} is now ${status}.`);
    } finally {
      setBusy(null);
    }
  };

  /** Adds the three Ministry terms for the year, skipping any already present. */
  const addMinistryTerms = async (year: AcademicYear) => {
    const yearNumber = Number(year.name.match(/\d{4}/)?.[0] ?? year.startsOn.slice(0, 4));
    const existing = state.terms
      .filter((item) => item.academicYearId === year.id)
      .map((item) => item.name.trim().toLowerCase());
    const missing = ministryTermsFor(yearNumber).filter(
      (term) => !existing.includes(term.name.toLowerCase()),
    );
    if (!missing.length) {
      toast.info(`All three Ministry terms are already on ${year.name}.`);
      return;
    }
    setBusy(year.id);
    try {
      for (const term of missing) {
        await enqueue({
          type: "academic.upsert",
          payload: { kind: "term", academicYearId: year.id, name: term.name, startsOn: term.startsOn, endsOn: term.endsOn },
        });
      }
      toast.success(`Added ${missing.length} Ministry term(s) to ${year.name}.`);
    } finally {
      setBusy(null);
    }
  };

  const makeCurrent = async (year: AcademicYear) => {
    setBusy(year.id);
    try {
      await enqueue({
        type: "academic.upsert",
        payload: { kind: "year", id: year.id, name: year.name, startsOn: year.startsOn, endsOn: year.endsOn, isCurrent: true },
      });
      toast.success(`${year.name} is now the current year.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Academic years"
        description="Open, close and archive years, and manage the terms inside them. Nothing is hardcoded — promotion reads these records."
      >
        <Button size="sm" disabled={!canManage} onClick={() => setYearDialog({})}>
          <CalendarPlus /> New academic year
        </Button>
      </PageHeader>

      {years.length === 0 ? (
        <EmptyState
          title="No academic years yet"
          hint="Create the year that is running now, then add its terms. Students cannot be placed until a year exists."
        />
      ) : (
        <div className="grid gap-4">
          {years.map((year) => {
            const terms = state.terms
              .filter((item) => item.academicYearId === year.id)
              .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
            const status = academicYearStatusOf(year);
            const students = state.enrollments.filter((item) => item.academicYearId === year.id).length;
            return (
              <Card key={year.id}>
                <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex flex-wrap items-center gap-2">
                      {year.name}
                      <Badge variant={year.isCurrent ? "default" : "secondary"}>{academicYearStatusLabel(year)}</Badge>
                    </CardTitle>
                    <CardDescription>
                      {year.startsOn} → {year.endsOn} · {students} placement(s) · {terms.length} term(s)
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {canManage && !year.isCurrent && status !== "archived" ? (
                      <Button size="sm" variant="outline" disabled={busy === year.id} onClick={() => void makeCurrent(year)}>
                        <CheckCircle2 /> Set current
                      </Button>
                    ) : null}
                    {canManage ? (
                      <Button size="sm" variant="outline" onClick={() => setYearDialog({ year })}>
                        <Pencil /> Edit
                      </Button>
                    ) : null}
                    {canManage ? (
                      <Button size="sm" variant="outline" onClick={() => setTermDialog({ yearId: year.id })}>
                        <CalendarPlus /> Add term
                      </Button>
                    ) : null}
                    {canManage && status !== "archived" ? (
                      <Button size="sm" variant="outline" disabled={busy === year.id} onClick={() => void addMinistryTerms(year)}>
                        {busy === year.id ? <Loader2 className="size-4 animate-spin" /> : <CalendarDays />} Ministry terms
                      </Button>
                    ) : null}
                    {canManage && status !== "closed" && status !== "archived" ? (
                      <Button size="sm" variant="outline" disabled={busy === year.id} onClick={() => void changeStatus(year, "closed")}>
                        <LockKeyhole /> Close year
                      </Button>
                    ) : null}
                    {canManage && status === "closed" ? (
                      <>
                        <Button size="sm" variant="outline" disabled={busy === year.id} onClick={() => void changeStatus(year, "open")}>
                          <RotateCcw /> Reopen
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy === year.id} onClick={() => void changeStatus(year, "archived")}>
                          <Archive /> Archive
                        </Button>
                      </>
                    ) : null}
                    {canManage && status === "archived" ? (
                      <Button size="sm" variant="outline" disabled={busy === year.id} onClick={() => void changeStatus(year, "open")}>
                        <RotateCcw /> Reopen archived year
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent>
                  {terms.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No terms yet. Add Term I, II and III to place assessments.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Term</TableHead>
                            <TableHead>Starts</TableHead>
                            <TableHead>Ends</TableHead>
                            <TableHead>Current</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {terms.map((term) => (
                            <TableRow key={term.id}>
                              <TableCell className="font-medium">{term.name}</TableCell>
                              <TableCell className="text-muted-foreground">{term.startsOn}</TableCell>
                              <TableCell className="text-muted-foreground">{term.endsOn}</TableCell>
                              <TableCell>
                                {term.isCurrent ? <Badge>Current</Badge> : <Badge variant="secondary">—</Badge>}
                              </TableCell>
                              <TableCell className="text-right">
                                {canManage ? (
                                  <Button size="sm" variant="outline" onClick={() => setTermDialog({ yearId: year.id, term })}>
                                    <Pencil /> Edit
                                  </Button>
                                ) : null}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <YearDialog
        draft={yearDialog}
        onOpenChange={(open) => !open && setYearDialog(null)}
        onSaved={() => {
          setYearDialog(null);
          void refresh();
        }}
      />
      <TermDialog
        draft={termDialog}
        onOpenChange={(open) => !open && setTermDialog(null)}
        onSaved={() => {
          setTermDialog(null);
          void refresh();
        }}
      />
    </div>
  );
}

function YearDialog({
  draft,
  onOpenChange,
  onSaved,
}: {
  draft: { year?: AcademicYear } | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { enqueue } = useApp();
  const existing = draft?.year;
  const currentYear = new Date().getFullYear();
  const [name, setName] = useState(existing?.name ?? String(currentYear));
  const [startsOn, setStartsOn] = useState(existing?.startsOn ?? `${currentYear}-02-01`);
  const [endsOn, setEndsOn] = useState(existing?.endsOn ?? `${currentYear}-12-05`);
  const [isCurrent, setIsCurrent] = useState(existing?.isCurrent ?? false);
  const [busy, setBusy] = useState(false);

  if (!draft) return null;

  const submit = async () => {
    if (!name.trim() || !startsOn || !endsOn) {
      toast.error("A name, start date and end date are required.");
      return;
    }
    if (endsOn <= startsOn) {
      toast.error("The end date must be after the start date.");
      return;
    }
    setBusy(true);
    try {
      await enqueue({
        type: "academic.upsert",
        payload: {
          kind: "year",
          id: existing?.id,
          name: name.trim(),
          startsOn,
          endsOn,
          isCurrent,
        },
      });
      toast.success(existing ? "Academic year updated." : "Academic year created.");
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit academic year" : "New academic year"}</DialogTitle>
          <DialogDescription>
            Closing or archiving a year never deletes its results or placements; it only stops new work being dated to it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="year-name">Name</Label>
            <Input id="year-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="2027" />
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="year-start">Starts on</Label>
              <Input id="year-start" type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="year-end">Ends on</Label>
              <Input id="year-end" type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={isCurrent}
              onChange={(event) => setIsCurrent(event.target.checked)}
            />
            Make this the current academic year
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TermDialog({
  draft,
  onOpenChange,
  onSaved,
}: {
  draft: { yearId: string; term?: Term } | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { state, enqueue } = useApp();
  const existing = draft?.term;
  const [name, setName] = useState(existing?.name ?? "Term I");
  const [startsOn, setStartsOn] = useState(existing?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(existing?.endsOn ?? "");
  const [isCurrent, setIsCurrent] = useState(existing?.isCurrent ?? false);
  const [busy, setBusy] = useState(false);

  if (!draft || !state) return null;
  const year = state.academicYears.find((item) => item.id === draft.yearId);

  const submit = async () => {
    if (!name.trim() || !startsOn || !endsOn) {
      toast.error("A term name and both dates are required.");
      return;
    }
    if (endsOn <= startsOn) {
      toast.error("The end date must be after the start date.");
      return;
    }
    setBusy(true);
    try {
      await enqueue({
        type: "academic.upsert",
        payload: {
          kind: "term",
          id: existing?.id,
          academicYearId: draft.yearId,
          name: name.trim(),
          startsOn,
          endsOn,
          isCurrent,
        },
      });
      toast.success(existing ? "Term updated." : "Term added.");
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit term" : `Add term to ${year?.name ?? "the year"}`}</DialogTitle>
          <DialogDescription>Assessments and results are dated to a term, so every year needs at least one.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="term-name">Name</Label>
            <Input id="term-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Term II" />
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="term-start">Starts on</Label>
              <Input id="term-start" type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="term-end">Ends on</Label>
              <Input id="term-end" type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={isCurrent}
              onChange={(event) => setIsCurrent(event.target.checked)}
            />
            Make this the current term
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
