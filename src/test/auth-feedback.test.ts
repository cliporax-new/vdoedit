import { describe, expect, it, vi } from "vitest";
import { authErrorMessage, identityChanged, waitForAuth } from "@/lib/auth-feedback";

describe("Authentication recovery", () => {
  it("classifies an already registered email without changing its account", () => {
    expect(authErrorMessage({ code: "user_already_exists" })).toContain("Sign in instead");
  });
  it("distinguishes a required current password from a weak new password", () => {
    expect(authErrorMessage({ code: "current_password_required" })).toContain("Enter your current password");
    expect(authErrorMessage({ code: "weak_password" })).toContain("stronger password");
  });
  it("shows a clear message when the sign-in service is unavailable", () => {
    expect(authErrorMessage({ status: 530, message: "HTTP 530" })).toContain("temporarily unavailable");
    expect(authErrorMessage({ message: "error code: 1016" })).toContain("temporarily unavailable");
  });
  it("does not treat same-user sign-in or refresh as an identity change", () => {
    expect(identityChanged("user-a", "user-a")).toBe(false);
    expect(identityChanged(null, "user-a")).toBe(true);
    expect(identityChanged("user-a", null)).toBe(true);
    expect(identityChanged("user-a", "user-b")).toBe(true);
  });
  it("releases a stuck request without automatically repeating it", async () => {
    vi.useFakeTimers();
    try {
      const request = waitForAuth(new Promise<never>(() => {}), 20000);
      const rejection = expect(request).rejects.toThrow("Authentication timed out");
      await vi.advanceTimersByTimeAsync(20000);
      await rejection;
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("preserves successful authentication results", async () => {
    expect(await waitForAuth(Promise.resolve({ signedIn: true }))).toEqual({ signedIn: true });
  });
  it("propagates a rejected request so the form can release its busy state", async () => {
    await expect(waitForAuth(Promise.reject(new Error("Network failure")))).rejects.toThrow("Network failure");
  });
});