import { describe, expect, it } from "vitest";
import { PASS_PLANS, passPlan, passPlanSchema, myPassSchema, passExpiryLabel } from "@/lib/pass";
import { SUPPORT_CATEGORIES, supportTicketSchema } from "@/lib/support";

describe("pass plans", () => {
  it("has Emma's four plans with exact prices and validity", () => {
    expect(PASS_PLANS.map(p => [p.id, p.priceCents, p.days])).toEqual([
      ["monthly", 1500, 30],
      ["six_month", 4900, 182],
      ["yearly", 9900, 365],
      ["lifetime", 49900, null],
    ]);
  });
  it("plan lookup and schema reject unknown plans (server decides price)", () => {
    expect(passPlan("yearly")?.priceCents).toBe(9900);
    expect(passPlan("free")).toBeNull();
    expect(passPlanSchema.safeParse("monthly").success).toBe(true);
    expect(passPlanSchema.safeParse("weekly").success).toBe(false);
    expect(passPlanSchema.safeParse(1500).success).toBe(false);
  });
  it("parses a pass status payload with devices", () => {
    const parsed = myPassSchema.parse({
      active: true, plan_id: "monthly", expires_at: "2027-02-01T00:00:00Z", device_limit: 1,
      devices: [{ id: "d1", label: "Chrome on Windows", created_at: "2027-01-02T00:00:00Z", last_seen_at: "2027-01-02T00:00:00Z" }],
      allowed: false,
    });
    expect(parsed.allowed).toBe(false);
    expect(passExpiryLabel({ ...parsed, expires_at: null })).toContain("Lifetime");
    expect(passExpiryLabel({ ...parsed, active: false })).toBe("No active pass");
  });
});

describe("support", () => {
  it("includes the extra-device category", () => {
    expect(SUPPORT_CATEGORIES.map(c => c.id)).toContain("extra_device");
  });
  it("parses a ticket thread", () => {
    const t = supportTicketSchema.parse({
      id: "t1", category: "extra_device", subject: "Extra device", status: "answered",
      created_at: "2027-01-02T00:00:00Z", updated_at: "2027-01-02T00:00:00Z",
      messages: [
        { id: "m1", is_admin: false, body: "Need 2 devices", created_at: "2027-01-02T00:00:00Z" },
        { id: "m2", is_admin: true, body: "Done, limit is 2", created_at: "2027-01-02T01:00:00Z" },
      ],
    });
    expect(t.messages[1]?.is_admin).toBe(true);
  });
});
