import type { Payment, StudentCharge } from "./types";

export function studentBalance(charges: StudentCharge[], payments: Payment[], studentId: string) {
  const charged = charges
    .filter((item) => item.studentId === studentId)
    .reduce((sum, item) => sum + item.amount, 0);
  const paid = payments
    .filter((item) => item.studentId === studentId && item.status === "verified")
    .reduce((sum, item) => sum + item.amount, 0);
  return charged - paid;
}

export function isDuplicatePayment(
  payments: Payment[],
  input: { idempotencyKey: string; mutationId: string; reference?: string; schoolId: string },
) {
  return payments.some((payment) => {
    if (payment.schoolId !== input.schoolId) return false;
    if (payment.idempotencyKey === input.idempotencyKey) return true;
    if (payment.mutationId === input.mutationId) return true;
    if (input.reference && payment.reference && payment.reference === input.reference) {
      return payment.status !== "rejected" && payment.status !== "reversed";
    }
    return false;
  });
}

export function formatUgx(amount: number) {
  return new Intl.NumberFormat("en-UG", {
    style: "currency",
    currency: "UGX",
    maximumFractionDigits: 0,
  }).format(amount);
}
