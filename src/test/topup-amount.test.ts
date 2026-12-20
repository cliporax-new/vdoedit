import { describe, expect, it } from "vitest";
import { topupAmountCents } from "@/lib/topup-amount";

describe("Wallet top-up amounts", () => {
  it("accepts the $1 minimum", () => expect(topupAmountCents("1")).toBe(100));
  it("accepts the $1000 maximum", () => expect(topupAmountCents("1000")).toBe(100000));
  it("converts exact cents", () => expect(topupAmountCents("5.25")).toBe(525));
  it.each(["", "0", "0.99", "1000.01", "-5", "5.001", "1e2", "Infinity"])("rejects invalid amount %s", value => {
    expect(topupAmountCents(value)).toBeNull();
  });
});