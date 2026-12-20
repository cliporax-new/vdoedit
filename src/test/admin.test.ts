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