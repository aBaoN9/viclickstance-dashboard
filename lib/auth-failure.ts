type AuthFailure = { status?: number; code?: string; name?: string };

const invalidSessionCodes = new Set([
  "bad_jwt", "session_not_found", "session_expired", "user_not_found",
  "refresh_token_not_found", "refresh_token_already_used"
]);

export function isTemporaryAuthFailure(error: unknown) {
  if (!error || typeof error !== "object") return true;
  const failure = error as AuthFailure;
  if (failure.name === "AuthRetryableFetchError" || failure.status === 429 || (failure.status ?? 0) >= 500) return true;
  if (invalidSessionCodes.has(failure.code ?? "") || failure.name === "AuthSessionMissingError") return false;
  return failure.status !== 401 && failure.status !== 403;
}
