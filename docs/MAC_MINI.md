# Mac mini deployment

The app runs natively on the Apple M4 / 16 GB Mac mini in
`/Users/vardahei/piano-trainer`. SSH from the original Linux server:

```bash
ssh vardahei-mac-mini
```

The browser address is
https://vardaheis-mac-mini.tail12766b.ts.net:9443/ (Tailscale devices only).
The existing https://openclaw.tail12766b.ts.net/ address also serves the Mac
app over the Linux `piano-mac-proxy.service` SSH tunnel. This address is now
tailnet-only too. Other Tailscale services were preserved.

## Runtime

Python 3.12, FFmpeg and Node from Homebrew; an isolated `.venv`; SQLite in
`storage/piano.db`; one local job worker (`JOB_EXECUTOR=local`). Redis and
Docker are not needed for this deployment. Both models currently use CPU
with four PyTorch threads. Apple GPU / MPS acceleration has not been tested.

The import dialog selects `piano_transcription` or `transkun`. The model is
stored on the prepared job for both file and YouTube imports and passed to
the worker. Explicit selections fail on model errors rather than silently
switching to another model. Neural inference runs in a managed child
process, so cancellation and timeouts can terminate it on Linux and macOS.

To install the runtime and register the app for launch at user login:

```bash
/opt/homebrew/bin/python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-macos.txt
# Preserve the deployment's .env and piano checkpoint in storage/models.
.venv/bin/python tools/install-macos-service.py
tailscale serve --bg --https=9443 http://127.0.0.1:4173
```

Launch agent: `~/Library/LaunchAgents/net.piano-trainer.server.plist`.
Logs: `storage/logs/server.log` and `storage/logs/server-error.log`.
The launch agent contains environment secrets and has mode 0600. Re-run
the installer after changing `.env`. Restart after updating Python code:

```bash
launchctl kickstart -k gui/$(id -u)/net.piano-trainer.server
```

Only restart while no import is running. Static frontend updates are built
with `npm ci && npm run build`; deploy `storage/static` together with the
source. The service listens only on `127.0.0.1:4173`; Tailscale terminates HTTPS.

## Migration and validation (2026-11-16)

The source database was backed up before transfer. Accounts/projects,
uploads, generated assets, model weights and files referenced by durable
jobs were copied; absolute job paths were rewritten for the Mac. Old,
unreferenced intermediate audio caches remain on Linux. The original
Linux API and Vite services are stopped and disabled; the source checkout
and data remain available for recovery.

The original 373-second recording completed on the Mac using Piano
Transcription Inference in 113 seconds including download and produced
1,908 notes. A 12-second fragment passed both complete transcription
pipelines: 7.6 seconds / 43 notes with Piano Transcription Inference and
5.1 seconds / 44 notes with Transkun V2. These are single-run observations,
not quality scores or general performance guarantees. Transkun also passed
the prepare/start/status/result HTTP flow with a real file upload.
