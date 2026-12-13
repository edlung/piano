"""Isolated neural inference: cancellation can terminate the whole model process."""

from __future__ import annotations

import argparse
import os
from pathlib import Path


def transcribe_primary(model, audio, rate, path):
    """Keep long sessions bounded. Five-second context follows the model's hop."""
    import numpy as np
    from piano_transcription_inference.inference import write_events_to_midi

    if len(audio) <= rate * 120:
        model.transcribe(audio, path)
        return
    notes = []
    pedals = []
    step = rate * 90
    for lo in range(0, len(audio), step):
        hi = min(len(audio), lo + step)
        left = max(0, lo - rate * 5)
        result = model.transcribe(audio[left : hi + rate * 5], None)
        for name, out in (("est_note_events", notes), ("est_pedal_events", pedals)):
            for item in result[name]:
                start = left / rate + float(item["onset_time"])
                if not lo / rate <= start < hi / rate:
                    continue
                end = min(len(audio) / rate, left / rate + float(item["offset_time"]))
                if end > start and np.isfinite(end):
                    out.append({**item, "onset_time": start, "offset_time": end})
        del result
    write_events_to_midi(start_time=0, note_events=notes, pedal_events=pedals, midi_path=path)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("backend", choices=["piano_transcription", "transkun"])
    parser.add_argument("audio")
    parser.add_argument("midi")
    args = parser.parse_args()

    load_inference(args.backend)(args.audio, args.midi)


def load_inference(backend):
    """One model instance. Live jobs remain in separate cancellable processes."""
    import soundfile as sf
    import soxr
    import torch

    def samples(path, rate, mono=False):
        audio, source_rate = sf.read(path, dtype="float32", always_2d=True)
        if mono:
            audio = audio.mean(axis=1)
        return soxr.resample(audio, source_rate, rate) if source_rate != rate else audio

    torch.set_num_threads(int(os.getenv("AUDIO_MODEL_THREADS", "4")))
    device = os.getenv("AUDIO_MODEL_DEVICE", "cpu")
    if backend == "piano_transcription":
        from piano_transcription_inference import PianoTranscription, sample_rate

        checkpoint = os.getenv(
            "PIANO_TRANSCRIPTION_CHECKPOINT_PATH",
            str(
                Path(os.getenv("PIANO_TRANSCRIPTION_MODEL_DIR", "storage/models/piano_transcription"))
                / "note_F1=0.9677_pedal_F1=0.9186.pth"
            ),
        )
        model = PianoTranscription(device=device, checkpoint_path=checkpoint, segment_samples=sample_rate * 10)
        # This library only moves CUDA models automatically. A benchmark on
        # Apple Silicon must use the actual model device, not just map_location.
        if device == "mps":
            model.model.to(device)
            if next(model.model.parameters()).device.type != "mps":
                raise RuntimeError("Piano model did not move to MPS")

        def primary(path, midi):
            audio = samples(path, sample_rate, mono=True)
            with torch.inference_mode():
                transcribe_primary(model, audio, sample_rate, midi)

        return primary
    if backend == "transkun":
        import moduleconf
        import transkun
        from transkun.Data import writeMidi

        pretrained = Path(transkun.__file__).parent / "pretrained"
        config = moduleconf.parseFromFile(str(pretrained / "2.0.conf"))["Model"]
        model = config.module.TransKun(conf=config.config).to(device)
        # These are the installed package's trusted, local pretrained weights.
        checkpoint = torch.load(pretrained / "2.0.pt", map_location=device, weights_only=False)
        model.load_state_dict(checkpoint.get("best_state_dict", checkpoint.get("state_dict")), strict=False)
        model.eval()

        def alternate(path, midi):
            audio = samples(path, model.fs)
            with torch.no_grad():
                notes = model.transcribe(torch.from_numpy(audio).to(device), discardSecondHalf=False)
            writeMidi(notes).write(midi)

        return alternate
    raise ValueError("Unknown model")


if __name__ == "__main__":
    main()
