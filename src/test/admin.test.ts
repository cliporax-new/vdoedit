import { describe, expect, it } from "vitest";
import { adminCreditSchema, manualCreditCents } from "@/lib/admin";

describe("Manual wallet credits", () => {
  it("credits a requested dollar amount as cents", () => {
    expect(manualCreditCents("25.50")).toBe(2550);
    expect(manualCreditCents("1")).toBe(100);
  });
  it("does not accept deductions or fractional cents", () => {
    expect(manualCreditCents("-1")).toBeNull();
    expect(manualCreditCents("0")).toBeNull();
    expect(manualCreditCents("1.001")).toBeNull();
  });
  it("enforces the per-action safety limit", () => {
    expect(manualCreditCents("1000")).toBe(100000);
    expect(manualCreditCents("1000.01")).toBeNull();
  });
  it("requires a valid target and retry identifier", () => {
    expect(adminCreditSchema.safeParse({ userId: "bad", amountCents: 100, note: "Credit", requestId: "bad" }).success).toBe(false);
  });
});
import { adminAdjustSchema, validateWalletAdjustment, signedAdjustmentCents } from "@/lib/admin";
describe("Manual wallet deductions", () => {
  it("rejects a deduction larger than the balance", () => {
    expect(validateWalletAdjustment(500, 501, "deduct")).toMatch(/more than the available balance/);
    expect(validateWalletAdjustment(500, 500, "deduct")).toBeNull();
  });
  it("rejects zero, negative and over-limit amounts", () => {
    expect(validateWalletAdjustment(500, 0, "deduct")).not.toBeNull();
    expect(validateWalletAdjustment(500, -100, "deduct")).not.toBeNull();
    expect(validateWalletAdjustment(500, 100001, "add")).not.toBeNull();
  });
  it("signs deductions negative and keeps credits positive", () => {
    expect(signedAdjustmentCents(250, "deduct")).toBe(-250);
    expect(signedAdjustmentCents(250, "add")).toBe(250);
  });
  it("requires direction and a valid target", () => {
    const base = { userId: "00000000-0000-4000-8000-000000000001", amountCents: 100, note: "Correction", requestId: "00000000-0000-4000-8000-000000000002", email: "a@b.com" };
    expect(adminAdjustSchema.safeParse({ ...base, direction: "deduct" }).success).toBe(true);
    expect(adminAdjustSchema.safeParse({ ...base, direction: "steal" }).success).toBe(false);
    expect(adminAdjustSchema.safeParse({ ...base, direction: "deduct", amountCents: -5 }).success).toBe(false);
  });
});
