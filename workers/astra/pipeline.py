"""Cloud stages run after a complete local result. Failures leave that result usable."""

from pathlib import Path

from workers.audio_analysis.managed_process import JobCancelled

from . import access, contract, transport
from .analysis import harmony, join, read_wave, windows

ROOT = Path.home() / ".piano-astra-studio"


def local_data(result):
    track = result.timeline_track
    clock = track.analysis.get("tempoEvents") or [dict(beat=0, bpm=track.analysis["tempo"])]

    def ms(beat):
        total = 0
        for k, item in enumerate(clock):
            end = min(beat, clock[k + 1]["beat"]) if k + 1 < len(clock) else beat
            total += (end - item["beat"]) * 60000 / item["bpm"]
            if end == beat:
                break
        return round(total)

    notes = [
        [n.pitch, ms(n.start), max(1, ms(n.start + n.duration) - ms(n.start)), "lead" if n.hand == "right" else "bass"]
        for n in track.notes
    ]
    return dict(
        events=notes,
        tempo=track.analysis["tempo"],
        chords=[[c.name, round(c.start * 1000), round(c.end * 1000)] for c in getattr(result.song_ir, "chords", [])],
    )


def merge(chunks, local, replies):
    groups = []
    missing = []
    for w in chunks:
        result = replies.get(w.index)
        if not result:
            missing.append(w.index)
            result = [[p, t - w.lo, d, r] for p, t, d, r in local["events"] if w.lo <= t < w.hi]
        groups.append(result)
    notes, duplicates = join(chunks, groups)
    return notes, missing, duplicates


def missing_melody(chunks, heard, local):
    """No model lead but sustained local upper-register activity warrants review."""
    gaps = []
    for w in chunks:
        if any(role == "lead" and w.start <= t < w.end for _, t, _, role in heard):
            continue
        upper = [t for p, t, _, r in local if w.start <= t < w.end and r == "lead" and p >= 55]
        if len(upper) >= 4 and max(upper) - min(upper) >= 3000:
            gaps.append([w.start, w.end])
    return gaps


def pack(opt, chunks, local, heard, accompaniment, *, problem=None, spent=0):
    notes, missing, removed = merge(chunks, local, heard)
    left = []
    gaps = []
    if opt.mode == "studio":
        for w in chunks:
            group = accompaniment.get(w.index)
            if not group:
                gaps.append([w.start, w.end])
                continue
            left.extend([[p, t + w.start, min(d, w.end - w.start - t), v] for p, t, d, v in group])
    return dict(
        mode=opt.mode,
        level=opt.level,
        style=opt.style,
        span=opt.span,
        events=notes,
        left=left,
        gaps=gaps,
        localWindows=missing,
        melodyGaps=missing_melody(chunks, notes, local["events"]),
        windows=len(chunks),
        removed=removed,
        reason=problem,
        costMicro=spent,
    )


async def enhance(attempt, wave, result):
    opt = access.options(attempt.job.get("backend"))
    if not opt:
        return
    data = result.timeline_track.analysis
    # Keep the source timeline and its MIDI unchanged for instant rollback.
    reason: str | None = "offline"
    paid = 0
    try:
        owner = attempt.job.get("ownerUserId")
        secret = await attempt.run_blocking(access.credential, owner)
        if not secret:
            data["astra"] = {"reason": "offline", "mode": opt.mode}
            return
        samples = await attempt.run_blocking(read_wave, Path(wave))
        chunks = list(windows(round(len(samples) / 16)))
        local = local_data(result)
        prefix = "studio16/" + attempt.job_id + "/"
        available = access.limit()
        allocation = (prefix, opt.cents * 10000)
        reason = None

        async def process(tag, create):
            nonlocal reason, paid
            answers = {}
            for start in range(0, len(chunks), 3):
                if reason:
                    break
                group = chunks[start : start + 3]
                label = "Читаем графики" if tag == "vision" else "Пишем сопровождение"
                await attempt.stage("astra_" + tag, f"{label} · {start + 1}–{start + len(group)} из {len(chunks)}")
                jobs = []
                for w in group:
                    if attempt.control.is_set():
                        raise JobCancelled()
                    try:
                        payload, decode = await attempt.run_blocking(create, w)
                    except ValueError:
                        continue
                    jobs.append((prefix + tag + "/" + str(w.index), payload, decode))
                if not jobs:
                    continue
                if attempt.control.is_set():
                    raise JobCancelled()
                rows = await attempt.run_blocking(
                    transport.batch, secret, ROOT, jobs, available, retain=False, allocation=allocation
                )
                for key, row in rows.items():
                    paid += row.get("reserved", 0)
                    if row.get("result"):
                        answers[int(key.split("/")[-1])] = row["result"]
                    elif row["status"] in ("budget", "busy", "unknown", "http_error", "check_pricing"):
                        reason = "budget" if row["status"] == "budget" else "provider"
                    elif row.get("cached"):
                        reason = "interrupted"
            return answers

        heard = await process("vision", lambda w: contract.vision(samples, w))
        left = {}
        if opt.mode == "studio" and heard and not reason:
            events, _, _ = merge(chunks, local, heard)
            hints = harmony(local["chords"])
            left = await process(
                "arrange",
                lambda w: contract.arranger(
                    events,
                    w,
                    local["tempo"],
                    opt.style,
                    opt.level,
                    opt.span,
                    hints,
                    data.get("separation", {}).get("drumAttacks", []),
                ),
            )
        data["astra"] = pack(opt, chunks, local, heard, left, problem=reason, spent=paid)
    except JobCancelled:
        raise
    except Exception:
        # No provider text, filesystem path or recording appears in API errors.
        data["astra"] = {"mode": opt.mode, "reason": "provider", "costMicro": paid}
