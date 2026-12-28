export function authErrorMessage(error: unknown): string {
  const value = error && typeof error === "object" ? error as { code?: string; message?: string; status?: number } : {};
  const code = value.code ?? "";
  const message = value.message ?? "";
  if (code === "user_already_exists" || /already registered/i.test(message)) return "This email already has an account. Sign in instead, or reset your password.";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(message)) return "The email or password is incorrect. Try again or reset your password.";
  if (/rate_limit|too_many/i.test(code)) return "Too many attempts. Please wait a moment before trying again.";
  if (code === "email_not_confirmed") return "This account needs email confirmation. Open the link in your email before signing in.";
  if (code === "current_password_required") return "Enter your current password to change it while signed in, or use an email recovery link.";
  if (code === "same_password") return "Choose a password different from your current password.";
  if (code === "reauthentication_needed") return "Please sign in again before changing your password, or request an email recovery link.";
  if (code === "weak_password") return "Choose a stronger password with at least 6 characters.";
  if ((value.status ?? 0) >= 500 || /^HTTP 5\d\d$/i.test(message.trim()) || /error code: 1016/i.test(message)) return "Sign-in service is temporarily unavailable. Please try again in a few minutes.";
  if (/fetch|network|timeout|timed out/i.test(message)) return "The connection is taking too long. Check your internet and try again.";
  return message || "We couldn't complete that request. Please try again.";
}

/** Bound UI waiting without retrying an account-creation request. */
export async function waitForAuth<T>(request: Promise<T>, milliseconds = 20000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Authentication timed out")), milliseconds);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

export function identityChanged(previousId: string | null, nextId: string | null): boolean {
  return previousId !== nextId;
}