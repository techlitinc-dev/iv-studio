#!/usr/bin/env bash
# Techlit Studio — install the app on a fresh Linux computer.
#
# Usage:
#   ./install.sh             install from ./dist (a .deb when one is there, else the AppImage)
#   ./install.sh --appimage  install the AppImage even when a .deb exists
#   ./install.sh --uninstall remove what this script installed
#
# The app is the whole system: ComfyUI, the node packs and the AI models install themselves on
# first launch (Settings → Setup), and updates arrive through the app. This script places the app
# plus the few OS pieces the app itself can't fetch: Electron's libraries (the .deb declares them;
# AppImages need libfuse2), and Python with the venv module for the offline workflow designer
# (Workflows → "Design a workflow — free, on this PC").
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_NAME="Techlit Studio"
DESKTOP_ID="techlit-studio"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf '\033[31mError: %s\033[0m\n' "$*" >&2; exit 1; }

install_done() {
  say ""
  say "$APP_NAME is installed. Start it from the applications menu, or:"
  say "  $1"
  say ""
  say "First launch walks you through setup: it installs ComfyUI and downloads the"
  say "AI models by itself (Settings → Setup). Your RunPod/Modal keys are only needed"
  say "if you want to render on a cloud GPU."
  exit 0
}

# --- what are we installing? -------------------------------------------------
DEB="$(ls -1 "$SCRIPT_DIR"/dist/*.deb 2>/dev/null | head -1 || true)"
APPIMAGE="$(ls -1 "$SCRIPT_DIR"/dist/"$DESKTOP_ID"*.AppImage "$SCRIPT_DIR"/dist/*.AppImage 2>/dev/null | head -1 || true)"

if [ "${1:-}" = "--uninstall" ]; then
  say "Removing $APP_NAME…"
  if [ -d /opt/$DESKTOP_ID ]; then
    sudo rm -rf /opt/$DESKTOP_ID /usr/local/bin/$DESKTOP_ID /usr/share/applications/$DESKTOP_ID.desktop
  else
    rm -rf "$HOME/.local/opt/$DESKTOP_ID" "$HOME/.local/bin/$DESKTOP_ID" "$HOME/.local/share/applications/$DESKTOP_ID.desktop"
  fi
  say "Removed. Your films and settings in the data folder stay."
  exit 0
fi

if [ "${1:-}" = "--appimage" ]; then DEB=""; fi
if [ -z "${DEB:-}" ] && [ -z "${APPIMAGE:-}" ]; then die "no installer found in $SCRIPT_DIR/dist — run 'npm run dist:linux' (or download a release) first."; fi
command -v sudo >/dev/null || say "note: sudo not found; installing just for this user"

# --- OS dependencies (apt systems only; other distros get a note) ------------
# python3-venv: the offline workflow designer builds its own Python env on first
# use. libfuse2: AppImages don't start without it (Ubuntu 22.04+ ships libfuse3 only).
apt_install() {
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@"
}
if command -v apt-get >/dev/null; then
  PKGS=()
  # a real probe: Debian/Ubuntu ship the venv module but split ensurepip out (python3-venv), so
  # `import venv` succeeding doesn't mean a venv can be made — try one in a temp dir
  if ! VTEST="$(mktemp -d)"; then VTEST=""; fi
  if [ -n "$VTEST" ] && ! python3 -m venv "$VTEST/v" >/dev/null 2>&1; then PKGS+=(python3 python3-venv); fi
  rm -rf "$VTEST" 2>/dev/null || true
  if [ -z "${DEB:-}" ] && ! ldconfig -p 2>/dev/null | grep -q libfuse; then PKGS+=(libfuse2); fi
  if [ "${#PKGS[@]}" -gt 0 ]; then
    say "Installing OS dependencies: ${PKGS[*]}"
    apt_install "${PKGS[@]}" || say "couldn't install: ${PKGS[*]} — the app installs, but the offline workflow designer (or the AppImage) may not start until you install them."
  fi
else
  say "note: on non-apt systems this script can't fetch dependencies:"
  [ -n "${DEB:-}" ] || say "  - AppImages need FUSE 2 (fuse2 package) if the app won't start"
  say "  - the offline workflow designer needs Python 3 with the venv module"
fi

# --- .deb route: apt resolves every runtime dependency itself ----------------
if [ -n "${DEB:-}" ] && command -v apt-get >/dev/null; then
  say "Installing $(basename "$DEB") with apt…"
  apt_install "$DEB"
  install_done "techlit-studio"
fi

# --- AppImage route ------------------------------------------------------------
[ -n "${APPIMAGE:-}" ] || die "no .deb and no AppImage; run 'npm run dist:linux' first"

# where it lands: system-wide with sudo, otherwise the user's home
if command -v sudo >/dev/null; then
  OPT=/opt/$DESKTOP_ID
  BIN=/usr/local/bin
  APPS=/usr/share/applications
  SUDO=sudo
else
  OPT="$HOME/.local/opt/$DESKTOP_ID"
  BIN="$HOME/.local/bin"
  APPS="$HOME/.local/share/applications"
  SUDO=
  mkdir -p "$BIN" "$APPS"
fi

say "Installing $APP_NAME (AppImage)…"
$SUDO mkdir -p "$OPT"
$SUDO cp "$APPIMAGE" "$OPT/$DESKTOP_ID.AppImage"
$SUDO chmod +x "$OPT/$DESKTOP_ID.AppImage"
$SUDO ln -sf "$OPT/$DESKTOP_ID.AppImage" "$BIN/$DESKTOP_ID"

# desktop entry with the app's icon
ICON="$OPT/icon.png"
[ -f "$SCRIPT_DIR/build/icon.png" ] && $SUDO cp "$SCRIPT_DIR/build/icon.png" "$ICON"
cat > /tmp/$DESKTOP_ID.desktop <<EOF
[Desktop Entry]
Name=$APP_NAME
Comment=Make films with MiniMax H3 in your own ComfyUI
Exec=$OPT/$DESKTOP_ID.AppImage %U
Icon=${ICON:-$OPT/$DESKTOP_ID.AppImage}
Type=Application
Categories=AudioVideo;Creation;
Terminal=false
StartupWMClass=IV Studio
EOF
$SUDO mv /tmp/$DESKTOP_ID.desktop "$APPS/$DESKTOP_ID.desktop"

install_done "$BIN/$DESKTOP_ID"
