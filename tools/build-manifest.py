#!/usr/bin/env python3
"""Build a multi-velocity piano sample manifest.json."""
import argparse, json, os


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dest-dir", required=True)
    parser.add_argument("--velocities", required=True, help="space-separated velocity layers, e.g. '3 7 11 15'")
    parser.add_argument("--notes", required=True, help="space-separated name:pitch pairs")
    args = parser.parse_args()

    velocity_layers = [int(v) for v in args.velocities.split()]
    velocity_ranges = _velocity_ranges(velocity_layers)

    notes_entries = args.notes.strip().split()
    notes = []
    for entry in notes_entries:
        name, pitch_str = entry.split(":")
        pitch = int(pitch_str)
        files = {}
        for vel in velocity_layers:
            file_name = f"{name}v{vel}.ogg"
            file_path = os.path.join(args.dest_dir, file_name)
            if os.path.exists(file_path):
                files[str(vel)] = file_name
        if files:
            notes.append({"pitch": pitch, "name": name, "files": files})

    manifest = {
        "description": "Salamander Grand Piano V3 — multi-velocity (4 layers)",
        "source": "https://archive.org/details/SalamanderGrandPianoV3",
        "author": "Alexander Holm",
        "license": "Creative Commons Attribution 3.0 Unported",
        "velocityLayers": velocity_layers,
        "velocityRanges": velocity_ranges,
        "notes": notes,
    }

    manifest_path = os.path.join(args.dest_dir, "manifest.json")
    with open(manifest_path, "w") as fh:
        json.dump(manifest, fh, indent=2)

    print(f"Manifest written: {len(notes)} notes × {len(velocity_layers)} layers → {manifest_path}")


def _velocity_ranges(layers):
    """Return upper-bound MIDI velocity for each layer (all but last)."""
    if len(layers) <= 1:
        return []
    step = 127 / len(layers)
    return [round(step * (i + 1)) for i in range(len(layers) - 1)]


if __name__ == "__main__":
    main()
