import { describe, expect, it } from "vitest";
import { applyMutation } from "./engine";
import { apply, applyDenied, fixture } from "./test-support";

describe("payment recording idempotency", () => {
  it("records a collection once with a receipt and ignores replays", () => {
    const { state, actor, record } = fixture();
    const cashier = actor("cashier");
    const studentId = state.students[0].id;

    const first = apply(
      state,
      cashier,
      record(cashier, "payment.record", {
        studentId,
        amount: 100000,
        method: "cash",
        reference: "REF-1",
        idempotencyKey: "key-1",
      }),
    );
    expect(first.payments).toHaveLength(1);
    expect(first.receipts.map((item) => item.number)).toEqual(["RC-00001"]);
    // An offline collection is never presented as verified funds.
    expect(first.payments[0].status).toBe("awaiting_verification");

    // A retry that regenerated the mutation id but kept the idempotency key.
    const replay = record(cashier, "payment.record", {
      studentId,
      amount: 100000,
      method: "cash",
      reference: "REF-1",
      idempotencyKey: "key-1",
    });
    const replayed = applyMutation(first, cashier, replay);
    expect(replayed).toMatchObject({ ok: true, warning: "Duplicate payment ignored" });
    expect(replayed.ok && replayed.state.payments).toHaveLength(1);

    // A different key carrying the same reference is still a duplicate.
    const sameReference = record(cashier, "payment.record", {
      studentId,
      amount: 100000,
      reference: "REF-1",
      idempotencyKey: "key-2",
    });
    expect(applyMutation(first, cashier, sameReference)).toMatchObject({
      ok: true,
      warning: "Duplicate payment ignored",
    });

    // Replaying the exact same mutation id is short-circuited by the engine.
    const original = record(cashier, "payment.record", { studentId, amount: 5000, idempotencyKey: "key-3" });
    const once = applyMutation(state, cashier, original);
    if (!once.ok) throw new Error(once.message);
    expect(applyMutation(once.state, cashier, original)).toMatchObject({ ok: true, warning: "Already processed" });
  });

  it("frees a reference for reuse only after the payment is reversed", () => {
    const { state, actor, record } = fixture();
    const cashier = actor("cashier");
    const bursar = actor("bursar");
    const studentId = state.students[0].id;

    const recorded = apply(
      state,
      cashier,
      record(cashier, "payment.record", { studentId, amount: 20000, reference: "MM-7788", idempotencyKey: "a" }),
    );
    const paymentId = recorded.payments[0].id;
    const verified = apply(recorded, bursar, record(bursar, "payment.verify", { paymentId }));

    // While verified, the same reference cannot be collected again.
    expect(
      applyMutation(verified, cashier, record(cashier, "payment.record", { studentId, amount: 20000, reference: "MM-7788", idempotencyKey: "b" })),
    ).toMatchObject({ ok: true, warning: "Duplicate payment ignored" });

    // After a reasoned reversal the reference may be collected again.
    const reversed = apply(verified, bursar, record(bursar, "payment.reverse", { paymentId, reason: "Wrong student" }));
    expect(reversed.payments[0].status).toBe("reversed");
    expect(reversed.auditLogs.at(-1)).toMatchObject({ action: "payment.reverse", reason: "Wrong student" });

    const again = apply(
      reversed,
      cashier,
      record(cashier, "payment.record", { studentId, amount: 20000, reference: "MM-7788", idempotencyKey: "c" }),
    );
    expect(again.payments).toHaveLength(2);
    expect(again.payments[1].status).toBe("awaiting_verification");
  });
});

describe("verification and reversal rules", () => {
  it("only the bursar verifies, and double verification is a no-op", () => {
    const { state, actor, record } = fixture();
    const cashier = actor("cashier");
    const bursar = actor("bursar");
    const studentId = state.students[1].id;

    const recorded = apply(
      state,
      cashier,
      record(cashier, "payment.record", { studentId, amount: 75000, idempotencyKey: "k1" }),
    );
    const paymentId = recorded.payments[0].id;

    applyDenied(recorded, cashier, record(cashier, "payment.verify", { paymentId }));
    applyDenied(recorded, bursar, record(bursar, "payment.verify", { paymentId: "pay_missing" }));

    const verified = apply(recorded, bursar, record(bursar, "payment.verify", { paymentId }));
    expect(verified.payments[0].status).toBe("verified");
    expect(verified.payments[0].verifiedByUserId).toBe(bursar.userId);

    expect(applyMutation(verified, bursar, record(bursar, "payment.verify", { paymentId }))).toMatchObject({
      ok: true,
      warning: "Already verified",
    });
  });

  it("reversals require a verified payment, a privileged role and a reason", () => {
    const { state, actor, record } = fixture();
    const cashier = actor("cashier");
    const bursar = actor("bursar");
    const studentId = state.students[1].id;

    const recorded = apply(
      state,
      cashier,
      record(cashier, "payment.record", { studentId, amount: 60000, idempotencyKey: "k2" }),
    );
    const paymentId = recorded.payments[0].id;

    applyDenied(recorded, cashier, record(cashier, "payment.reverse", { paymentId, reason: "nope" }));
    // Unverified payments cannot be reversed at all.
    applyDenied(recorded, bursar, record(bursar, "payment.reverse", { paymentId, reason: "nope" }));

    const verified = apply(recorded, bursar, record(bursar, "payment.verify", { paymentId }));
    applyDenied(verified, bursar, record(bursar, "payment.reverse", { paymentId }), "invalid");

    const reversed = apply(verified, bursar, record(bursar, "payment.reverse", { paymentId, reason: "Wrong student" }));
    expect(reversed.payments[0].status).toBe("reversed");
    expect(reversed.auditLogs.at(-1)?.before).toBe("verified");
  });
});

describe("privileged finance operations", () => {
  it("cashiers cannot configure fees, verify, reverse or record expenses", () => {
    const { state, actor, record } = fixture();
    const cashier = actor("cashier");

    applyDenied(state, cashier, record(cashier, "fees.structure", { name: "New levy", amount: 1000 }));
    applyDenied(state, cashier, record(cashier, "fees.assess", { feeStructureId: "fee_x" }));
    applyDenied(state, cashier, record(cashier, "fees.charge", { studentId: state.students[0].id, amount: 1000 }));
    applyDenied(state, cashier, record(cashier, "payment.verify", { paymentId: "pay_x" }));
    applyDenied(state, cashier, record(cashier, "payment.reverse", { paymentId: "pay_x", reason: "r" }));
    applyDenied(state, cashier, record(cashier, "expense.record", { amount: 1000, category: "general" }));

    const bursar = actor("bursar");
    const next = apply(
      state,
      bursar,
      record(bursar, "expense.record", { amount: 45000, category: "utilities", description: "Bulbs" }),
    );
    expect(next.expenses).toHaveLength(1);
    expect(next.expenses[0].recordedByUserId).toBe(bursar.userId);
  });
});

describe("owner-controlled fee structures", () => {
  it("edits a fee structure in place instead of duplicating it", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");

    const created = apply(state, owner, record(owner, "fees.structure", { name: "Tuition", amount: 200000 }));
    const structure = created.feeStructures[created.feeStructures.length - 1];

    const edited = apply(
      created,
      owner,
      record(owner, "fees.structure", { id: structure.id, name: "Tuition (revised)", amount: 250000 }),
    );
    const sameId = edited.feeStructures.filter((item) => item.id === structure.id);
    expect(sameId).toHaveLength(1);
    expect(sameId[0]).toMatchObject({ name: "Tuition (revised)", amount: 250000 });
  });

  it("never bills the same student twice for the same structure", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");

    const created = apply(state, owner, record(owner, "fees.structure", { name: "Meals", amount: 50000 }));
    const structure = created.feeStructures[created.feeStructures.length - 1];

    const posted = apply(created, owner, record(owner, "fees.assess", { feeStructureId: structure.id }));
    expect(posted.charges.length).toBeGreaterThan(created.charges.length);

    const replay = applyMutation(posted, owner, record(owner, "fees.assess", { feeStructureId: structure.id }));
    expect(replay).toMatchObject({ ok: true, warning: "Every student in that group is already charged." });
    if (!replay.ok) throw new Error(replay.message);
    expect(replay.state.charges).toHaveLength(posted.charges.length);
  });

  it("charges one student without touching anyone else", () => {
    const { state, actor, record } = fixture();
    const owner = actor("owner");
    const studentId = state.students[0].id;
    const othersBefore = state.charges.filter((item) => item.studentId !== studentId).length;

    const next = apply(
      state,
      owner,
      record(owner, "fees.charge", { studentId, amount: 15000, description: "Boarding fee" }),
    );
    expect(next.charges).toHaveLength(state.charges.length + 1);
    expect(next.charges[next.charges.length - 1]).toMatchObject({ studentId, amount: 15000, description: "Boarding fee" });
    expect(next.charges.filter((item) => item.studentId !== studentId)).toHaveLength(othersBefore);
  });
});
