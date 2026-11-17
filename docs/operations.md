# Integration Operations

This document covers technical integration behavior. For the product overview, start with the [README](../README.md).

## Google Drive Write Access

- My Drive folders require OAuth for an account with write access. A service account is intended for folders in a Shared Drive; read access or `canAddChildren` on My Drive does not give a service account storage quota.
- When OAuth is configured, the application uses OAuth. An expired or revoked token, or an incomplete OAuth configuration, blocks synchronization rather than silently falling back to a service account.
- Check OAuth application publishing status and token validity in your own Google Cloud project when investigating authentication failures. Do not assume that a refresh token remains valid indefinitely.
- Update local and production secrets securely when restoring access. Verify the connection before recovering affected jobs; do not place tokens in logs, scripts, or Git.
- Processing submission checks root-folder write access before export. If Drive is blocked, processed data is retained and handoff waits for a successful export.

## Drive Retry Queue

- Cron `/api/system/cron/retry-drive` is configured to run every ten minutes. Annotation submission records the submission and queues synchronization work rather than running the shared worker in the submission request.
- The worker checks Drive connectivity before claiming work. OAuth errors and manifest locks do not consume content retry attempts.
- Service-account storage-quota failures are treated as authentication or configuration failures. The worker does not claim work when preflight is blocked.
- Jobs are claimed individually. The worker stops taking more work when fewer than 120 seconds remain in its request budget; unclaimed work stays queued.
- Stale running jobs and jobs exhausted by authentication or manifest-lock failures have bounded recovery behavior. Records whose raw synchronization already succeeded can be reconciled without uploading the source again.
- A manager can call `POST /api/system/retry-jobs` with a narrowly scoped recovery request. This API requires a manager session; do not publish session tokens or production job identifiers.
- Audits distinguish a confirmed missing file from a file that cannot currently be verified. Both can block handoff, but a connection failure does not prove that a file is lost.
