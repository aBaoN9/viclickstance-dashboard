export type DriveFailureKind = "AUTH" | "CONTENTION" | "OTHER";

export function driveFailureKind(error: unknown): DriveFailureKind {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (error && typeof error === "object" && "code" in error && error.code === "DRIVE_AUTH_REQUIRED") return "AUTH";
  if (/DRIVE_AUTH_REQUIRED|service accounts? do not have storage quota/i.test(message)) return "AUTH";
  if (/invalid_grant|token has been expired or revoked|invalid credentials|login required|insufficient authentication|insufficient permissions|not configured|google drive.*(?:401|403)|oauth.*(?:expired|revoked)/i.test(message)) return "AUTH";
  if (/Drive đang (?:đồng bộ manifest|tạo thư mục)/i.test(message)) return "CONTENTION";
  return "OTHER";
}

export function retryFailureState(attempts: number, maxAttempts: number, error: unknown) {
  const kind = driveFailureKind(error);
  const nextAttempts = kind === "OTHER" ? attempts : Math.max(0, attempts - 1);
  return {
    kind,
    attempts: nextAttempts,
    status: nextAttempts >= maxAttempts ? "FAILED" as const : "PENDING" as const,
    delayMinutes: kind === "AUTH" ? 30 : kind === "CONTENTION" ? 5 : Math.min(60, 2 ** Math.max(0, attempts - 1))
  };
}

export function retryRecoveryEligible(job: { status: string; attempts: number; max_attempts: number; locked_at: string | null; last_error: string | null; payload: Record<string, unknown> | null }, now = Date.now()) {
  if (Number(job.payload?.driveRecoveryCount ?? 0) >= 3) return false;
  const expired = job.status === "RUNNING" && Boolean(job.locked_at) && Date.parse(job.locked_at!) < now - 15 * 60_000;
  return expired || (job.status === "FAILED" && job.attempts >= job.max_attempts && driveFailureKind(job.last_error) !== "OTHER");
}
