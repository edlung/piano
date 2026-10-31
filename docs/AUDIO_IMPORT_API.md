# Audio Import API: prepare → start

Contract for `/api/audio-import/*` (ratified SOL-C08 clarification of D4/D5).
The legacy `/api/audio-jobs` contract is separate and unchanged, except that
its synchronous (mock / environment-only) path refuses `runDemucs=1`: Demucs
runs only inside a queued real-transcription job, never in the API process.

## Authorization

Every request about a job needs its principal: the owning account
(`Authorization: Bearer …`) or, for guests, the job-scoped capability returned
by prepare (`X-Job-Capability: …`, valid for `GUEST_CAPABILITY_TTL_HOURS`).
A job id alone grants nothing; unauthorized requests get `404`.
WebSocket clients send `{"capability": …}` / `{"token": …}` as their first
message, never in the URL; expiry closes the socket with code `4401`.

## Endpoints

| Request | Result |
| --- | --- |
| `POST /api/audio-import/jobs` (multipart `sourceType=file`, `file`; or JSON `{"sourceType":"youtube","url":…}`) | `200 {jobId, status:"prepared", expiresAt, capability?}`. Source staged under a server-generated directory. **Nothing is downloaded, queued or executed.** `400` invalid input, `408` intake timeout, `413` too large (declared or actually received bytes), `503` prepared quota full (checked before any body byte is read). |
| `POST /api/audio-import/jobs/{id}/start` | The only way a job runs. `200` current status (`queued`/`processing`/`completed`) — idempotent for the same job. `409` reservation expired or cancelled (never revived; expiry is judged at the moment of the start decision, after any database lock wait). `503` active-job limit reached; the reservation stays `prepared`, retry the same id. |
| `GET /api/audio-import/jobs/{id}` | Status, including `prepared` with `expiresAt`. Used to resolve an uncertain start. |
| `DELETE /api/audio-import/jobs/{id}` | `prepared` → `cancelled` (staged files removed); `queued` → `cancelled`; `processing` → `cancelRequested:true` until the worker has actually stopped. |
| `GET …/{id}/result`, `GET /api/files/{id}/output.mid`, `WS /api/ws/jobs/{id}` | Unchanged. |

Compatibility: a client that only sends the old one-step POST now receives a
`prepared` reservation that expires without execution; it must call `start`.
There is no auto-start fallback.

## Intake ownership

Before the first body byte is read, prepare durably inserts a `prepared`
row with stage `receiving`.  It is admitted under the prepared quota and
charged the most it may stage — the declared `Content-Length`, or the full
upload bound when the length is unknown — so concurrent uploads in flight
count against the count *and* byte quota.  The multipart body is parsed as
it arrives and the file is written straight into the row's private
directory (no in-memory copy, no spooled copy elsewhere); a body larger than
its declared length is refused.  On success the charge drops to the staged
bytes and the `PREPARED_TTL_SECONDS` lifetime starts.  Any failure ends the
row and removes its files.  If the process dies during intake, the charged
row expires `UPLOAD_INTAKE_TIMEOUT_SECONDS` + 60 s after intake began (the
writer stops at its deadline, before that) and the sweep removes its
directory.  A `receiving` row can never be started.

## Lifetimes and bounds

| Setting | Default | Meaning |
| --- | --- | --- |
| `PREPARED_TTL_SECONDS` | 120 | An unstarted reservation expires (start is refused at its decision after this). |
| `JOB_RECOVERY_INTERVAL_SECONDS` | 30 | Sweep interval: expired reservations are ended and their files deleted. Physical cleanup bound = TTL + one interval (for a crashed intake: intake timeout + 60 s + one interval); a failed deletion keeps counting against the quota and is retried; an already absent directory counts as removed. The sweep runs independently of job hand-off, so a stalled broker cannot delay it. |
| `MAX_PREPARED_JOBS` / `MAX_PREPARED_BYTES_MB` | 16 / 1024 | Separate quota for reservations (count / staged bytes still on disk). |
| `MAX_ACTIVE_JOBS` | 8 | Queued + processing jobs, checked atomically at start. |
| `MAX_UPLOAD_SIZE_MB` / `UPLOAD_INTAKE_TIMEOUT_SECONDS` | 100 / 600 | Server intake limits on actually received bytes and elapsed time (receiving and staging). |
| `JOB_MAX_RUNTIME_SECONDS` | 1200 | One attempt is stopped cooperatively and fails after this (below Celery's 1500 s soft limit). |
| `JOB_MAX_ATTEMPTS` | 2 | Executions of one job, however attempts end (release on shutdown, Celery time limit, lost lease); then `interrupted`. |
| `BROKER_TIMEOUT_SECONDS` / `BROKER_CALL_TIMEOUT_SECONDS` | 5 / 8 | Broker socket timeouts; the API waits at most this long for any broker call and keeps one outstanding, so a stalled broker cannot hang requests or the recovery loop. |

## Client behaviour (apps/web)

1. Prepare with an owner `AbortSignal` and a deadline of 20 s + upload time at
   256 KiB/s; closing/replacing the import aborts it at once.
2. Persist the recovery handle `{jobId, capability, expiresAt, state}` in
   `localStorage` **before** start (write verified). If storing fails, the job
   is not started and the reservation is cancelled.
3. Start with its own 15 s deadline. An uncertain result is resolved with
   `GET` status and a retry of the same id (up to 3 attempts), never a new prepare.
4. Abandonment (close, Escape, new import, other document) aborts transport;
   with a known id it records `cancel_pending` and sends `DELETE` up to 3
   times. Pending cancels are retried by the recovery passes below.
5. The explicit Cancel button reports only what is known.  Before a start
   request was sent: "request aborted, the job never ran".  Once a start was
   sent (its reply may be lost while the job already runs): "cancellation
   requested" while watching the job; the final message says whether
   processing had begun and stopped (job `attempts` > 0) or the job never
   ran.  Status, result and watch requests use the page's in-memory
   capability, so they stay authorized after the handle is forgotten.

### Page loss and recovery policy

The page that runs an import holds a Web Lock named after its job while it
owns it; the browser releases it when the page closes or crashes.  At page
load and every 15 s while any page of the app is open, recovery applies:

- an explicit `cancel_pending` intent is always retried (bounded attempts
  per pass), also right after an immediate reload;
- an import whose owning page is gone (no page holds its lock; browsers
  without Web Locks: handle not refreshed for 20 s) is **cancelled** —
  unstarted → cancelled before it can run; running → cooperative
  cancellation;
- imports owned by a live page, including throttled background tabs, are
  left alone;
- handles older than 24 h (the guest capability lifetime) are dropped.

So a lost prepare response or a tab closed before start costs zero
execution (the reservation expires: TTL + sweep), and a job started by a
page that went away continues only as bounded background work under the
normal job lifecycle until a page of the app is open again.  Unload-time
delivery is not relied upon.
