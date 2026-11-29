/**
 * SomaSchool: Financial & Administrative Validator
 *
 * Validates fee structure coverage, unverified payments, duplicate transaction references,
 * cash session float reconciliations, and payment idempotency.
 */

import type { ReasoningState } from "./reasoning-engine";
import { formatUgx } from "@/lib/domain/finance";

export interface FinancialFinding {
  id: string;
  ruleId: string;
  severity: "error" | "warning" | "info";
  category: "unverified_payment" | "duplicate_reference" | "missing_fee_structure" | "cash_reconciliation";
  title: string;
  message: string;
  paymentId?: string;
  studentId?: string;
  classId?: string;
  evidence: Record<string, unknown>;
}

/**
 * Validates financial and fee administrative records
 */
export function validateFinancialRecords(state: ReasoningState): FinancialFinding[] {
  const findings: FinancialFinding[] = [];

  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const classMap = new Map(state.classes.map((c) => [c.id, c]));

  // 1. Unverified Payments Check
  const awaitingVerification = state.payments.filter((p) => p.status === "awaiting_verification");
  if (awaitingVerification.length > 0) {
    const totalAwaitingAmount = awaitingVerification.reduce((sum, p) => sum + p.amount, 0);
    findings.push({
      id: "fin-find-unverified-summary",
      ruleId: "UG-RULE-FIN-01",
      severity: "warning",
      category: "unverified_payment",
      title: "Unverified Payments Pending Bursar Review",
      message: `There are ${awaitingVerification.length} payments totaling ${formatUgx(totalAwaitingAmount)} awaiting Bursar verification.`,
      evidence: { count: awaitingVerification.length, totalAmount: totalAwaitingAmount },
    });
  }

  // 2. Duplicate Payment Reference Check
  const seenRefs = new Map<string, string>();
  for (const payment of state.payments) {
    if (!payment.reference || payment.status === "rejected" || payment.status === "reversed") continue;

    const refClean = payment.reference.trim().toUpperCase();
    if (seenRefs.has(refClean)) {
      const prevPaymentId = seenRefs.get(refClean);
      const student = studentMap.get(payment.studentId);
      const studentName = student ? `${student.firstName} ${student.lastName}` : payment.studentId;
      findings.push({
        id: `fin-find-dup-ref-${payment.id}`,
        ruleId: "UG-RULE-FIN-01",
        severity: "error",
        category: "duplicate_reference",
        paymentId: payment.id,
        studentId: payment.studentId,
        title: "Duplicate Payment Reference Detected",
        message: `Payment reference '${payment.reference}' for ${studentName} (${formatUgx(payment.amount)}) is duplicated on payment record ${prevPaymentId}.`,
        evidence: { reference: payment.reference, duplicatePaymentId: prevPaymentId },
      });
    } else {
      seenRefs.set(refClean, payment.id);
    }
  }

  // 3. Fee Structure Coverage per Class
  const activeClasses = state.classes.filter((c) => c.active);
  const currentTermId = state.school.termId;

  for (const schoolClass of activeClasses) {
    const classFees = state.feeStructures.filter(
      (f) => f.active && (f.classId === schoolClass.id || !f.classId) && (!currentTermId || f.termId === currentTermId),
    );

    if (classFees.length === 0) {
      findings.push({
        id: `fin-find-nofee-${schoolClass.id}`,
        ruleId: "UG-RULE-FIN-01",
        severity: "info",
        category: "missing_fee_structure",
        classId: schoolClass.id,
        title: "Missing Class Fee Structure",
        message: `No active fee structure is configured for class '${schoolClass.name}' in the current academic term.`,
        evidence: { classId: schoolClass.id },
      });
    }
  }

  // 4. Cash Session Reconciliation Check
  for (const session of state.cashSessions) {
    if (session.closedAt && session.closingAmount !== undefined) {
      const sessionPayments = state.payments.filter(
        (p) => p.cashSessionId === session.id && p.status === "verified" && p.method === "cash",
      );

      const totalCashCollected = sessionPayments.reduce((sum, p) => sum + p.amount, 0);
      const expectedClosing = session.openingFloat + totalCashCollected;

      if (session.closingAmount !== expectedClosing) {
        const diff = session.closingAmount - expectedClosing;
        findings.push({
          id: `fin-find-reconcile-${session.id}`,
          ruleId: "UG-RULE-FIN-01",
          severity: "warning",
          category: "cash_reconciliation",
          title: "Cash Session Discrepancy",
          message: `Cash session closed by cashier with ${formatUgx(session.closingAmount)}, but calculated expected amount was ${formatUgx(expectedClosing)} (Variance: ${formatUgx(diff)}).`,
          evidence: {
            openingFloat: session.openingFloat,
            cashCollected: totalCashCollected,
            expectedClosing,
            actualClosing: session.closingAmount,
            variance: diff,
          },
        });
      }
    }
  }

  return findings;
}
