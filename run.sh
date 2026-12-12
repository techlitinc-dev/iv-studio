#!/usr/bin/env bash
# Run Techlit Studio (iv-studio) in development mode.
#
# Usage:
#   ./run.sh              dev mode with auto-restart on main/preload/service changes (Vite hot-reloads the UI)
#   ./run.sh --no-watch   dev mode without restarting Electron on main-process changes
#   ./run.sh --build      production build (npm run build), then launch the built app
#   Any other flags are passed through to electron-vite.
set -euo pipefail

cd "$(dirname "$0")"

WATCH=1
MODE=dev
EXTRA=()
for arg in "$@"; do
  case "$arg" in
    --no-watch) WATCH=0 ;;
    --watch) WATCH=1 ;;
    --build|--prod) MODE=build ;;
    *) EXTRA+=("$arg") ;;
  esac
done

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Error: Node.js 20+ and npm are required (https://nodejs.org)." >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js 20+ is required (found $(node -v))." >&2
  exit 1
fi

# Install when node_modules is missing or package-lock.json changed since the last install.
if [ ! -d node_modules ] || { [ -f package-lock.json ] && [ ! -f node_modules/.package-lock.json -o package-lock.json -nt node_modules/.package-lock.json ]; }; then
  echo "Installing dependencies..."
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
fi

if [ "$MODE" = build ]; then
  npm run build
  exec npm start -- "${EXTRA[@]}"
fi

ARGS=(--noSandbox)
[ "$WATCH" = 1 ] && ARGS+=(--watch)
if [ "${#EXTRA[@]}" -gt 0 ]; then
  ARGS+=("${EXTRA[@]}")
fi

# --noSandbox: chrome-sandbox in node_modules lacks the root setuid bit,
# which makes Electron abort on Linux. Fine for local dev only.
# --watch: electron-vite v6 only restarts Electron on main/preload changes when this is set.
exec npm run dev -- "${ARGS[@]}"
