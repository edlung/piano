#!/bin/zsh
# Run only in the explicitly requested interactive terminal.
set -eu
cd "$HOME/piano-trainer-dev"
exec .venv/bin/python -m tools.astra_lab.enroll "$@"
