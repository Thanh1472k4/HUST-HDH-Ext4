#!/usr/bin/env bash
set -euo pipefail

PORT="${1:-8080}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEMO_DIR="${SCRIPT_DIR}/demo"

echo ">> Dang khoi chay UI Preview (Standby 4 + Setup 2) tai: http://localhost:${PORT}"
echo ">> Nhan Ctrl+C de dung."

if command -v xdg-open >/dev/null 2>&1; then
    (sleep 0.6 && xdg-open "http://localhost:${PORT}" >/dev/null 2>&1) &
fi

exec python3 -m http.server "${PORT}" --directory "${DEMO_DIR}"
