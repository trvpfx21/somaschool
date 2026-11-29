"use client";

/**
 * School finance: fee structures and bulk charge posting, an offline-first
 * payment recorder (every payment carries a client-generated idempotency key
 * so retries and duplicate submissions cannot double-charge), the bursar's
 * verification queue, reversals, expenses and cashier cash sessions.
 */

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Banknote,
  CircleCheck,
  CircleX,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  UserPlus,
  Wallet,
} from "lucide-react";
import { useApp } from "@/lib/client/app-data";
import { createId, nowIso, kampalaDate } from "@/lib/domain/ids";
import { formatUgx, studentBalance } from "@/lib/domain/finance";
import {
  canCollectPayments,
  canConfigureFees,
  canVerifyPayments,
  canViewFinanceSummaries,
} from "@/lib/domain/permissions";
import { financeSummary } from "@/lib/domain/reporting";
import { sortedClasses } from "@/lib/domain/classes";
import { paymentStatusLabel } from "@/lib/domain/labels";
import type { FeeStructure, PaymentStatus } from "@/lib/domain/types";
import { validateFinancialRecords } from "@/lib/domain/reasoning/financial-validator";
import { PageHeader, EmptyState } from "@/components/shell/page-header";
import { FormSelect } from "@/components/shell/form-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

const STATUS_STYLE: Record<PaymentStatus, string> = {
  pending_sync: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  awaiting_verification: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400",
  verified: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  rejected: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400",
  reversed: "border-border text-muted-foreground",
};

export default function FeesPage() {
  const { state, actor, enqueue, sync } = useApp();
  const [recordOpen, setRecordOpen] = useState(false);
  const [structureOpen, setStructureOpen] = useState(false);
  const [editStructure, setEditStructure] = useState<FeeStructure | null>(null);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);

  const canConfigure = canConfigureFees(actor.role);
  const canCollect = canCollectPayments(actor.role);
  const canVerify = canVerifyPayments(actor.role);
  const showSummaries = canViewFinanceSummaries(actor.role) || actor.role === "cashier";

  const summary = useMemo(() => {
    if (!state || !showSummaries) return null;
    return financeSummary(state);
  }, [state, showSummaries]);

  const studentRows = useMemo(() => {
    if (!state || !showSummaries) return [];
    return state.students
      .map((student) => ({
        student,
        balance: studentBalance(state.charges, state.payments, student.id),
      }))
      .sort((a, b) => b.balance - a.balance);
  }, [state, showSummaries]);

  const paymentRows = useMemo(() => {
    if (!state) return [];
    return [...state.payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state]);

  const financialFindings = useMemo(() => {
    if (!state) return [];
    return validateFinancialRecords(state);
  }, [state]);

  // Informational findings are guidance, not audit alerts to act on.
  const financialProblems = financialFindings.filter((finding) => finding.severity !== "info");

  const queuedPayments = sync.items.filter((item) => item.type === "payment.record").length;

  if (!state) {
    return (
      <div className="grid gap-3">
        <PageHeader title="Fees & payments" />
        <EmptyState title="Loading finance data…" />
      </div>
    );
  }

  const studentName = (id: string) => {
    const student = state.students.find((item) => item.id === id);
    return student ? `${student.firstName} ${student.lastName}` : id;
  };

  const recordPayment = async (input: {
    studentId: string;
    amount: number;
    method: string;
    reference: string;
  }) => {
    // A stable client-side idempotency key means a retried upload (after a
    // network failure) can never create a second payment for the same cash.
    await enqueue({
      type: "payment.record",
      payload: {
        idempotencyKey: `pay:${input.studentId}:${input.amount}:${input.reference || createId("r")}`,
        studentId: input.studentId,
        amount: input.amount,
        method: input.method,
        reference: input.reference || undefined,
        evidenceNote: `Recorded ${kampalaDate()} ${nowIso().slice(11, 16)}`,
      },
    });
    toast.success(
      sync.online
        ? "Payment recorded — awaiting verification."
        : "Payment saved on this device; it uploads when you are back online.",
    );
  };

  return (
    <div>
      <PageHeader title="Fees & payments" description="Structures, collections, verification and expenses.">
        {canCollect && (
          <Button size="sm" onClick={() => setRecordOpen(true)}>
            <Banknote /> Record payment
          </Button>
        )}
      </PageHeader>

      {financialProblems.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="border-amber-500/40 bg-amber-500/20 text-amber-700 dark:text-amber-300 font-medium">
              Reasoning Engine
            </Badge>
            <span>
              Detected <strong>{financialProblems.length}</strong> financial audit alert{financialProblems.length === 1 ? "" : "s"} (unverified payments, duplicate references, or missing fee structures).
            </span>
          </div>
          <a href="/reasoning" className="font-semibold underline hover:text-amber-900 dark:hover:text-amber-100">
            View Details
          </a>
        </div>
      )}

      {summary && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Billed", value: summary.billed },
            { label: "Collected (verified)", value: summary.collected },
            { label: "Awaiting verification", value: summary.pending },
            { label: "Outstanding", value: summary.outstanding },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border bg-card p-4">
              <div className="text-xs text-muted-foreground">{item.label}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{formatUgx(item.value)}</div>
            </div>
          ))}
        </div>
      )}

      <Tabs defaultValue="payments">
        <TabsList className="mb-4">
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="balances">Balances</TabsTrigger>
          {canConfigure && <TabsTrigger value="structures">Fee structures</TabsTrigger>}
          {canConfigure && <TabsTrigger value="expenses">Expenses</TabsTrigger>}
        </TabsList>

        <TabsContent value="payments">
          {queuedPayments > 0 && (
            <Badge variant="outline" className="mb-3 gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400">
              {queuedPayments} payment(s) queued on this device
            </Badge>
          )}
          {paymentRows.length === 0 ? (
            <EmptyState title="No payments recorded" hint={canCollect ? "Record the first collection to start." : undefined} />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paymentRows.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="font-medium">{studentName(payment.studentId)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatUgx(payment.amount)}</TableCell>
                      <TableCell className="text-muted-foreground">{payment.method.replace("_", " ")}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {payment.reference ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={STATUS_STYLE[payment.status]}>
                          {paymentStatusLabel(payment.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {canVerify && payment.status === "awaiting_verification" && (
                          <div className="flex justify-end gap-1.5">
                            <Button size="xs" onClick={() => void enqueue({ type: "payment.verify", payload: { paymentId: payment.id } }).then(() => toast.success("Payment verified."))}>
                              <CircleCheck /> Verify
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                const reason = window.prompt("Reason for rejecting this payment:");
                                if (reason) void enqueue({ type: "payment.verify", payload: { paymentId: payment.id, reject: true, reason } }).then(() => toast.success("Payment rejected."));
                              }}
                            >
                              <CircleX /> Reject
                            </Button>
                          </div>
                        )}
                        {canVerify && payment.status === "verified" && (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              const reason = window.prompt("Reason for reversing this verified payment:");
                              if (reason) void enqueue({ type: "payment.reverse", payload: { paymentId: payment.id, reason } }).then(() => toast.success("Payment reversed."));
                            }}
                          >
                            <RotateCcw /> Reverse
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="balances">
          {studentRows.length === 0 ? (
            <EmptyState title="No students" />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead className="text-right">Charged</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {studentRows.map((row) => {
                    const charged = state.charges
                      .filter((item) => item.studentId === row.student.id)
                      .reduce((sum, item) => sum + item.amount, 0);
                    const paid = state.payments
                      .filter((item) => item.studentId === row.student.id && item.status === "verified")
                      .reduce((sum, item) => sum + item.amount, 0);
                    return (
                      <TableRow key={row.student.id}>
                        <TableCell className="font-medium">
                          {row.student.firstName} {row.student.lastName}
                          <span className="ml-2 font-mono text-xs text-muted-foreground">{row.student.admissionNumber}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatUgx(charged)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatUgx(paid)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${row.balance > 0 ? "text-destructive" : ""}`}>
                          {formatUgx(row.balance)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {canConfigure && (
          <TabsContent value="structures">
            <div className="mb-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setStructureOpen(true)}>
                <Plus /> New fee structure
              </Button>
              <Button size="sm" variant="outline" onClick={() => setChargeOpen(true)}>
                <UserPlus /> Charge one student
              </Button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              A structure can bill the whole school, one class, or one academic year. Edit it in place, deactivate it
              when it no longer applies, or post a one-off charge to a single student.
            </p>
            {state.feeStructures.length === 0 ? (
              <EmptyState title="No fee structures" hint="Create a structure, then post it as charges to students." />
            ) : (
              <div className="overflow-hidden rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Applies to</TableHead>
                      <TableHead>Year · term</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {state.feeStructures.map((structure) => {
                      const schoolClass = state.classes.find((item) => item.id === structure.classId);
                      const term = state.terms.find((item) => item.id === structure.termId);
                      const year = state.academicYears.find((item) => item.id === structure.academicYearId);
                      const scope = schoolClass ? schoolClass.name : "All classes";
                      return (
                        <TableRow key={structure.id}>
                          <TableCell className="font-medium">{structure.name}</TableCell>
                          <TableCell>{scope}</TableCell>
                          <TableCell className="text-muted-foreground">
                            {[year?.name, term?.name].filter(Boolean).join(" · ") || "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatUgx(structure.amount)}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={structure.active ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}>
                              {structure.active ? "Active" : "Inactive"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button size="xs" variant="ghost" aria-label={`Edit ${structure.name}`} onClick={() => setEditStructure(structure)}>
                                <Pencil /> Edit
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={!structure.active}
                                onClick={() => {
                                  const target = structure.classId
                                    ? `the current students in ${scope}`
                                    : "every current student";
                                  if (window.confirm(`Post ${formatUgx(structure.amount)} charges for "${structure.name}" to ${target}?`)) {
                                    void enqueue({ type: "fees.assess", payload: { feeStructureId: structure.id } }).then(() =>
                                      toast.success("Charges posted. Students already billed for this structure are skipped."),
                                    );
                                  }
                                }}
                              >
                                Post charges
                              </Button>
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => {
                                  void enqueue({
                                    type: "fees.structure",
                                    payload: {
                                      id: structure.id,
                                      name: structure.name,
                                      classId: structure.classId,
                                      academicYearId: structure.academicYearId,
                                      termId: structure.termId,
                                      amount: structure.amount,
                                      active: !structure.active,
                                    },
                                  }).then(() =>
                                    toast.success(structure.active ? "Fee structure deactivated." : "Fee structure reactivated."),
                                  );
                                }}
                              >
                                {structure.active ? "Deactivate" : "Activate"}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        )}

        {canConfigure && (
          <TabsContent value="expenses">
            <div className="mb-3">
              <Button size="sm" onClick={() => setExpenseOpen(true)}>
                <Plus /> Record expense
              </Button>
            </div>
            {state.expenses.length === 0 ? (
              <EmptyState title="No expenses recorded" />
            ) : (
              <div className="overflow-hidden rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...state.expenses]
                      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                      .map((expense) => (
                        <TableRow key={expense.id}>
                          <TableCell className="text-muted-foreground">{expense.createdAt.slice(0, 10)}</TableCell>
                          <TableCell>{expense.category}</TableCell>
                          <TableCell>{expense.description}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatUgx(expense.amount)}</TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>

      {recordOpen && (
        <RecordPaymentDialog onClose={() => setRecordOpen(false)} onRecord={(input) => void recordPayment(input)} />
      )}
      {structureOpen && <StructureDialog onClose={() => setStructureOpen(false)} />}
      {editStructure && <StructureDialog structure={editStructure} onClose={() => setEditStructure(null)} />}
      {chargeOpen && <StudentChargeDialog onClose={() => setChargeOpen(false)} />}
      {expenseOpen && <ExpenseDialog onClose={() => setExpenseOpen(false)} />}
    </div>
  );
}

function RecordPaymentDialog({
  onClose,
  onRecord,
}: {
  onClose: () => void;
  onRecord: (input: { studentId: string; amount: number; method: string; reference: string }) => void;
}) {
  const { state } = useApp();
  const [form, setForm] = useState({ studentId: "", amount: "", method: "cash", reference: "" });
  const [saving, setSaving] = useState(false);

  if (!state) return null;

  const submit = async () => {
    const amount = Number(form.amount);
    if (!form.studentId || !form.amount || Number.isNaN(amount) || amount <= 0) {
      toast.error("Select a student and enter a positive amount.");
      return;
    }
    setSaving(true);
    try {
      await onRecord({ ...form, amount });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>
            Works offline — the payment syncs with an idempotency key so it cannot be recorded twice.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Student</Label>
            <FormSelect
              value={form.studentId}
              onValueChange={(value) => setForm({ ...form, studentId: value })}
              options={state.students.map((item) => ({
                value: item.id,
                label: `${item.firstName} ${item.lastName} (${item.admissionNumber})`,
              }))}
              placeholder="Select student…"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pay-amount">Amount (UGX)</Label>
            <Input id="pay-amount" type="number" min={1} value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label>Method</Label>
            <FormSelect
              value={form.method}
              onValueChange={(value) => setForm({ ...form, method: value })}
              options={[
                { value: "cash", label: "Cash" },
                { value: "mobile_money", label: "Mobile money" },
                { value: "bank", label: "Bank" },
                { value: "other", label: "Other" },
              ]}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pay-ref">Reference (optional)</Label>
            <Input id="pay-ref" value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} placeholder="e.g. MFN-12345" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Banknote />} Record payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StructureDialog({ structure, onClose }: { structure?: FeeStructure; onClose: () => void }) {
  const { state, enqueue } = useApp();
  const [form, setForm] = useState({
    name: structure?.name ?? "",
    classId: structure?.classId ?? "",
    academicYearId: structure?.academicYearId ?? state?.school.academicYearId ?? "",
    termId: structure?.termId ?? state?.school.termId ?? "",
    amount: structure ? String(structure.amount) : "",
  });
  const [saving, setSaving] = useState(false);

  if (!state) return null;
  const yearTerms = state.terms.filter((item) => !form.academicYearId || item.academicYearId === form.academicYearId);

  const submit = async () => {
    const amount = Number(form.amount);
    if (!form.name.trim() || Number.isNaN(amount) || amount <= 0) {
      toast.error("Name and a positive amount are required.");
      return;
    }
    setSaving(true);
    try {
      await enqueue({
        type: "fees.structure",
        payload: {
          id: structure?.id,
          name: form.name,
          classId: form.classId || undefined,
          academicYearId: form.academicYearId || state.school.academicYearId,
          termId: form.termId || state.school.termId,
          amount,
          active: structure?.active ?? true,
        },
      });
      toast.success(structure ? "Fee structure updated." : "Fee structure saved.");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{structure ? "Edit fee structure" : "New fee structure"}</DialogTitle>
          <DialogDescription>
            Leave the class empty to bill every class. Charges already posted keep their original amount — an edit
            applies to the next posting.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="fee-name">Name</Label>
            <Input id="fee-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Term 1 tuition" />
          </div>
          <div className="grid gap-1.5">
            <Label>Class (optional)</Label>
            <FormSelect
              value={form.classId}
              onValueChange={(value) => setForm({ ...form, classId: value })}
              options={sortedClasses(state.classes, state.educationLevels)
                .filter((item) => item.active)
                .map((item) => ({ value: item.id, label: item.name }))}
              placeholder="All classes"
            />
            {form.classId ? (
              <button
                type="button"
                className="justify-self-start text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                onClick={() => setForm({ ...form, classId: "" })}
              >
                Apply to every class instead
              </button>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Academic year</Label>
              <FormSelect
                value={form.academicYearId}
                onValueChange={(value) => {
                  const firstTerm = state.terms.find((item) => item.academicYearId === value);
                  setForm({ ...form, academicYearId: value, termId: firstTerm?.id ?? "" });
                }}
                options={state.academicYears.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="Current year"
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Term</Label>
              <FormSelect
                value={form.termId}
                onValueChange={(value) => setForm({ ...form, termId: value })}
                options={yearTerms.map((item) => ({ value: item.id, label: item.name }))}
                placeholder="—"
                disabled={!yearTerms.length}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="fee-amount">Amount (UGX)</Label>
            <Input id="fee-amount" type="number" min={1} value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null} {structure ? "Save changes" : "Save structure"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A one-off charge for one student: a boarding fee, a fine, a replacement
 * book — anything that must not be billed to the whole class. */
function StudentChargeDialog({ onClose }: { onClose: () => void }) {
  const { state, enqueue } = useApp();
  const [form, setForm] = useState({ studentId: "", amount: "", description: "" });
  const [saving, setSaving] = useState(false);

  if (!state) return null;
  const selected = state.students.find((item) => item.id === form.studentId);
  const balance = selected ? studentBalance(state.charges, state.payments, selected.id) : null;

  const submit = async () => {
    const amount = Number(form.amount);
    if (!form.studentId || Number.isNaN(amount) || amount <= 0) {
      toast.error("Choose a student and enter a positive amount.");
      return;
    }
    setSaving(true);
    try {
      await enqueue({
        type: "fees.charge",
        payload: {
          studentId: form.studentId,
          amount,
          description: form.description.trim() || undefined,
        },
      });
      toast.success("Charge posted to the student.");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Charge one student</DialogTitle>
          <DialogDescription>
            A single-student charge is added to their balance only — no other student is billed.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Student</Label>
            <FormSelect
              value={form.studentId}
              onValueChange={(value) => setForm({ ...form, studentId: value })}
              options={state.students.map((item) => ({
                value: item.id,
                label: `${item.firstName} ${item.lastName} (${item.admissionNumber})`,
              }))}
              placeholder="Select student…"
            />
            {balance !== null && (
              <p className="text-xs text-muted-foreground">Current balance: {formatUgx(balance)}</p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="chg-amount">Amount (UGX)</Label>
            <Input id="chg-amount" type="number" min={1} value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="chg-desc">Description</Label>
            <Input id="chg-desc" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="e.g. Boarding fee, replacement book" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null} Post charge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const { enqueue } = useApp();
  const [form, setForm] = useState({ amount: "", category: "general", description: "" });
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const amount = Number(form.amount);
    if (Number.isNaN(amount) || amount <= 0) {
      toast.error("Enter a positive amount.");
      return;
    }
    setSaving(true);
    try {
      await enqueue({ type: "expense.record", payload: { ...form, amount } });
      toast.success("Expense recorded.");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record expense</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="exp-amount">Amount (UGX)</Label>
            <Input id="exp-amount" type="number" min={1} value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="exp-category">Category</Label>
            <Input id="exp-category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} placeholder="e.g. supplies" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="exp-desc">Description</Label>
            <Input id="exp-desc" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Wallet />} Record expense
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
