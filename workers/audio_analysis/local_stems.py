"""Pinned Mac mini separator. Never consult a remote model catalogue."""

import hashlib
from pathlib import Path

from .managed_process import checkpoint

NAME = "955717e8-8726e21a.th"
DIGEST = "8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4"


def verified(directory: Path) -> Path:
    path = directory / NAME
    if path.is_symlink() or not path.is_file():
        raise RuntimeError("HTDemucs weights unavailable locally")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != DIGEST:
            raise RuntimeError("Invalid HTDemucs checkpoint")
    return path


def separate(input_path: Path, workspace: Path) -> dict[str, Path]:
    import torch
    from demucs.states import load_model

    from workers.audio_analysis.audio_pipeline import split_model

    path = verified(Path(torch.hub.get_dir()) / "checkpoints")
    checkpoint()
    model = load_model(path)
    model.eval()
    checkpoint()
    # The spectral path uses complex transforms. Avoid optional MPS fallbacks
    # and GPU contention with the instrument models on the shared machine.
    return split_model(input_path, workspace, model, "cpu")
