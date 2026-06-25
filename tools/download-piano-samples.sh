#!/usr/bin/env bash
# Download Salamander Grand Piano v3 multi-velocity OGG samples from npm.
# Usage: bash tools/download-piano-samples.sh
#
# Uses npm pack to download @audio-samples/piano-velocity{3,7,11,15} packages,
# then renames D#→Ds and F#→Fs (# is invalid in URLs).
set -euo pipefail

VELOCITY_LAYERS=(3 7 11 15)
PKG_VERSION="1.0.5"
DEST_DIR="apps/web/assets/piano/salamander-multi"

# Note list — every minor third, same 30 notes as the original Salamander subset
NOTES=(
  "A0:21"  "C1:24"  "Ds1:27" "Fs1:30"
  "A1:33"  "C2:36"  "Ds2:39" "Fs2:42"
  "A2:45"  "C3:48"  "Ds3:51" "Fs3:54"
  "A3:57"  "C4:60"  "Ds4:63" "Fs4:66"
  "A4:69"  "C5:72"  "Ds5:75" "Fs5:78"
  "A5:81"  "C6:84"  "Ds6:87" "Fs6:90"
  "A6:93"  "C7:96"  "Ds7:99" "Fs7:102"
  "A7:105" "C8:108"
)

# npm packages use D#/F# (with hash) in filenames
NPM_NOTE_NAMES=(
  "A0:21"  "C1:24"  "D#1:27" "F#1:30"
  "A1:33"  "C2:36"  "D#2:39" "F#2:42"
  "A2:45"  "C3:48"  "D#3:51" "F#3:54"
  "A3:57"  "C4:60"  "D#4:63" "F#4:66"
  "A4:69"  "C5:72"  "D#5:75" "F#5:78"
  "A5:81"  "C6:84"  "D#6:87" "F#6:90"
  "A6:93"  "C7:96"  "D#7:99" "F#7:102"
  "A7:105" "C8:108"
)

rm -rf "$DEST_DIR"
mkdir -p "$DEST_DIR"

WORK_DIR=$(mktemp -d)
trap "rm -rf $WORK_DIR" EXIT

echo "Downloading Salamander samples via npm..."
TOTAL=$(( ${#NOTES[@]} * ${#VELOCITY_LAYERS[@]} ))
echo "Expected: $TOTAL files (${#NOTES[@]} notes × ${#VELOCITY_LAYERS[@]} velocity layers)"

for VEL in "${VELOCITY_LAYERS[@]}"; do
  PKG="@audio-samples/piano-velocity${VEL}@${PKG_VERSION}"
  echo ""
  echo "=== velocity $VEL: $PKG ==="

  cd "$WORK_DIR"
  npm pack "$PKG" 2>&1 | tail -1
  tar xzf "audio-samples-piano-velocity${VEL}-${PKG_VERSION}.tgz"

  # Copy OGG files, renaming D#→Ds, F#→Fs
  copied=0
  for f in package/audio/*.ogg; do
    basename=$(basename "$f")
    newname=$(echo "$basename" | sed 's/D#/Ds/; s/F#/Fs/')
    cp "$f" "$OLDPWD/$DEST_DIR/$newname"
    copied=$((copied + 1))
  done
  echo "  → $copied files copied"

  cd "$OLDPWD"
done

echo ""
echo "Building manifest..."
python3 "$(dirname "$0")/build-manifest.py" \
  --dest-dir "$DEST_DIR" \
  --velocities "${VELOCITY_LAYERS[*]}" \
  --notes "${NOTES[*]}"

echo ""
echo "Done. Samples in $DEST_DIR"
ls "$DEST_DIR"/*.ogg 2>/dev/null | wc -l | xargs echo "Total OGG files:"
du -sh "$DEST_DIR" | cut -f1 | xargs echo "Total size:"
