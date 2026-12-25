#!/bin/zsh
set -euo pipefail
PORT="${PORT:-3001}"
if curl -sf -X POST "http://localhost:${PORT}/api/system/shutdown" >/dev/null 2>&1; then
  echo "OpeningForge and all Stockfish processes have been cleanly stopped."
else
  echo "OpeningForge is not currently running on port ${PORT}."
fi
