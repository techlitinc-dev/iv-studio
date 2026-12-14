#!/usr/bin/env bash
# Techlit Studio — one-click install of the whole system on a fresh Linux computer:
#   1. OS dependencies (apt: Python venv, git, ffmpeg, build tools; FUSE 2 for AppImages)
#   2. the app — a .deb or AppImage from ./dist, building one first when this is the repo without a dist
#   3. a local ComfyUI in ~/ComfyUI (the render engine): ComfyUI at the version the app is tested with,
#      torch at the pinned CUDA build, and the same node packs the app installs — Techlit Studio finds
#      it by itself (Settings → ComfyUI) and starts it with its own venv Python
#   4. Hermes, the agent behind the chat and LookDev / Create prompt direction (its official installer puts
#      hermes-acp where the app looks; pick a vision-capable model with `hermes model` so it sees your pictures)
#   5. optional (--local-editor): the in-app Local ComfyUI editor — a CPU-only clone of RunPod ComfyUI
#      (same version, node packs and mirrored 0-byte model list) for editing Muse Director workflows free
#
# The AI models are the one big thing this script does NOT fetch by default: the app downloads them itself
# on first launch (Settings → Setup). Pass --models to pre-download them here (~60 GB, asked first), and
# --recommended-loras for the tested H3 LoRA shelf (~1.2 GB: Camera Motion, Natural Face Speech, Motion
# Continuity Repair, Spatial Physics, FPV, 360° Orbit, Transformation, Turnaround).
#
# Usage:
#   ./install.sh                  everything above
#   ./install.sh --models         ...and pre-download the required H3 models into the local ComfyUI
#   ./install.sh --optional-models  ...every model, optional ones too
#   ./install.sh --recommended-loras  ...and the tested H3 LoRA shelf (--loras works too)
#   ./install.sh --hermes-setup   ...and run `hermes setup` + `hermes model` at the end (pick a vision model)
#   ./install.sh --local-editor   ...and pre-install the CPU-only Local ComfyUI editor (~1 GB, RunPod clone)
#   ./install.sh --yes            don't ask, assume yes
#   ./install.sh --dry-run        print every step without changing anything
#   ./install.sh --cpu            torch's CPU build for ComfyUI even when an NVIDIA GPU is present
#   ./install.sh --no-app / --no-comfyui / --no-hermes / --no-os   skip a part
#   STEPS="os app" ./install.sh   the same, for scripts
#   ./install.sh --comfyui-dir DIR  where the local ComfyUI goes (default ~/ComfyUI)
#   ./install.sh --appimage       install the AppImage even when a .deb exists
#   ./install.sh --uninstall      remove the app (your data, ComfyUI and models stay)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_NAME="Techlit Studio"
DESKTOP_ID="techlit-studio"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
note() { printf '%s\n' "$*"; }
die() { printf '\033[31mError: %s\033[0m\n' "$*" >&2; exit 1; }
confirm() { # $1 = question; true on yes (or --yes)
  [ "${ASSUME_YES:-0}" = 1 ] && return 0
  printf '%s [y/N] ' "$1"
  read -r a
  [ "$a" = y ] || [ "$a" = Y ]
}
run() { # echo in a dry run, execute otherwise
  if [ "${DRY_RUN:-0}" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi
}

# --- flags -------------------------------------------------------------------
ASSUME_YES=0
DRY_RUN=0
FORCE_CPU=0
WANT_MODELS=0
MODELS_OPTIONAL=0
WANT_LORAS=0
HERMES_SETUP=0
APPIMAGE_PREF=0
COMFYUI_DIR="$HOME/ComfyUI"
STEPS="${STEPS:-os app comfyui hermes}"
while [ $# -gt 0 ]; do
  case "$1" in
    --uninstall) UNINSTALL=1 ;;
    --models) WANT_MODELS=1 ;;
    --optional-models) WANT_MODELS=1; MODELS_OPTIONAL=1 ;;
    --recommended-loras|--loras) WANT_LORAS=1 ;;
    --hermes-setup) HERMES_SETUP=1 ;;
    --yes) ASSUME_YES=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --cpu) FORCE_CPU=1 ;;
    --local-editor) WANT_EDITOR=1; STEPS="$STEPS editor" ;;
    --appimage) APPIMAGE_PREF=1 ;;
    --comfyui-dir) [ $# -ge 2 ] || die "--comfyui-dir needs a folder"; COMFYUI_DIR="$2"; shift ;;
    --no-os) STEPS="${STEPS//os/}" ;;
    --no-app) STEPS="${STEPS//app/}" ;;
    --no-comfyui) STEPS="${STEPS//comfyui/}" ;;
    --no-hermes) STEPS="${STEPS//hermes/}" ;;
    *) die "unknown flag: $1 (see the header for usage)" ;;
  esac
  shift
done
want() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac }
have_node() { command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; }
nvidia_here() { [ "$FORCE_CPU" = 0 ] && command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1; }

if [ "${UNINSTALL:-0}" = 1 ]; then
  say "Removing $APP_NAME…"
  if [ -d /opt/$DESKTOP_ID ]; then
    sudo rm -rf /opt/$DESKTOP_ID /usr/local/bin/$DESKTOP_ID /usr/share/applications/$DESKTOP_ID.desktop
  else
    rm -rf "$HOME/.local/opt/$DESKTOP_ID" "$HOME/.local/bin/$DESKTOP_ID" "$HOME/.local/share/applications/$DESKTOP_ID.desktop"
  fi
  say "Removed. Your films and settings in the data folder stay; so do $COMFYUI_DIR and ~/.hermes (delete those by hand if you want them gone)."
  exit 0
fi

# --- 1. OS dependencies -------------------------------------------------------
step_os() {
  if ! command -v apt-get >/dev/null; then
    note "non-apt system: please make sure Python 3 (venv module), git, curl, ffmpeg and a C toolchain are installed."
    note "(AppImages also need FUSE 2 if the app won't start.)"
    return 0
  fi
  local pkgs=()
  # Debian splits ensurepip into python3-venv, so `import venv` passing doesn't prove a venv can be made
  local vtest
  vtest="$(mktemp -d)"
  if ! python3 -m venv "$vtest/v" >/dev/null 2>&1; then pkgs+=(python3 python3-venv); fi
  rm -rf "$vtest"
  command -v git >/dev/null 2>&1 || pkgs+=(git)
  command -v curl >/dev/null 2>&1 || pkgs+=(curl)
  command -v ffmpeg >/dev/null 2>&1 || pkgs+=(ffmpeg)
  command -v cc >/dev/null 2>&1 || pkgs+=(build-essential)
  # libfuse2 only matters for the AppImage
  local deb=""
  deb="$(ls -1 "$SCRIPT_DIR"/dist/*.deb 2>/dev/null | head -1 || true)"
  if [ "$APPIMAGE_PREF" = 1 ] || [ -z "$deb" ]; then
    ldconfig -p 2>/dev/null | grep -q libfuse || pkgs+=(libfuse2)
  fi
  if [ "${#pkgs[@]}" -eq 0 ]; then note "OS dependencies: already there"; return 0; fi
  # de-duplicate
  local uniq
  uniq=$(printf '%s\n' "${pkgs[@]}" | sort -u | tr '\n' ' ')
  say "Installing OS dependencies: $uniq"
  if [ "$DRY_RUN" = 1 ]; then printf '+ sudo apt-get update && sudo apt-get install -y --no-install-recommends %s\n' "$uniq"; return 0; fi
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $uniq \
    || say "couldn't install: $uniq — continue, but ComfyUI packs that build native pieces may fail (run: sudo apt-get install $uniq)"
}

# --- 2. the app ---------------------------------------------------------------
install_done() { # app is in place; the remaining steps (and the closing note) still run
  say ""
  say "$APP_NAME is installed. Start it from the applications menu, or: $1"
}

step_app() {
  local deb appimage
  deb="$(ls -1 "$SCRIPT_DIR"/dist/*.deb 2>/dev/null | head -1 || true)"
  appimage="$(ls -1 "$SCRIPT_DIR"/dist/"$DESKTOP_ID"*.AppImage "$SCRIPT_DIR"/dist/*.AppImage 2>/dev/null | head -1 || true)"
  [ "$APPIMAGE_PREF" = 1 ] && deb=""
  if [ -z "$deb" ] && [ -z "$appimage" ]; then
    have_node || die "no installer in $SCRIPT_DIR/dist and no Node.js here. Install Node.js 20+ (nodejs.org) and rerun, or download a release and put it in dist/."
    say "no installer in dist — building the app from this repo (npm ci, then dist:linux)…"
    if [ "$DRY_RUN" = 1 ]; then
      printf '+ (cd %s && npm ci && npm run dist:linux)\n' "$SCRIPT_DIR"
      printf '+ (the .deb or AppImage that produces then installs as below)\n'
      return 0
    fi
    (cd "$SCRIPT_DIR" && npm ci && npm run dist:linux)
    deb="$(ls -1 "$SCRIPT_DIR"/dist/*.deb 2>/dev/null | head -1 || true)"
    appimage="$(ls -1 "$SCRIPT_DIR"/dist/"$DESKTOP_ID"*.AppImage "$SCRIPT_DIR"/dist/*.AppImage 2>/dev/null | head -1 || true)"
    [ "$APPIMAGE_PREF" = 1 ] && deb=""
  fi
  [ -n "$deb" ] || [ -n "$appimage" ] || die "dist:linux produced nothing — check the build output above."

  if [ -n "$deb" ] && command -v apt-get >/dev/null; then
    say "Installing $(basename "$deb") with apt…"
    if [ "$DRY_RUN" = 1 ]; then printf '+ sudo apt-get install -y %s\n' "$deb"; else sudo apt-get install -y "$deb"; fi
    install_done "techlit-studio"
    return 0
  fi

  local opt bin apps sudo=
  if command -v sudo >/dev/null; then
    opt=/opt/$DESKTOP_ID; bin=/usr/local/bin; apps=/usr/share/applications; sudo=sudo
  else
    opt="$HOME/.local/opt/$DESKTOP_ID"; bin="$HOME/.local/bin"; apps="$HOME/.local/share/applications"
    mkdir -p "$bin" "$apps"
  fi
  say "Installing $APP_NAME (AppImage)…"
  run $sudo mkdir -p "$opt"
  run $sudo cp "$appimage" "$opt/$DESKTOP_ID.AppImage"
  if [ "$DRY_RUN" = 1 ]; then
    printf '+ chmod +x / symlink / desktop entry\n'
  else
    $sudo chmod +x "$opt/$DESKTOP_ID.AppImage"
    $sudo ln -sf "$opt/$DESKTOP_ID.AppImage" "$bin/$DESKTOP_ID"
    local icon="$opt/icon.png"
    [ -f "$SCRIPT_DIR/build/icon.png" ] && $sudo cp "$SCRIPT_DIR/build/icon.png" "$icon"
    cat > "/tmp/$DESKTOP_ID.desktop" <<EOF
[Desktop Entry]
Name=$APP_NAME
Comment=Make films with MiniMax H3 in your own ComfyUI
Exec=$opt/$DESKTOP_ID.AppImage %U
Icon=${icon:-$opt/$DESKTOP_ID.AppImage}
Type=Application
Categories=AudioVideo;Creation;
Terminal=false
StartupWMClass=Techlit Studio
EOF
    $sudo mv "/tmp/$DESKTOP_ID.desktop" "$apps/$DESKTOP_ID.desktop"
  fi
  install_done "$bin/$DESKTOP_ID"
}

# --- 3. local ComfyUI ---------------------------------------------------------
step_comfyui() {
  local dir="$COMFYUI_DIR"
  local tag repo torch_index torch_pkgs
  tag="$(node -p "require('$SCRIPT_DIR/resources/cloud/cloud.json').comfyui.tag" 2>/dev/null || echo v0.45.6)"
  repo="$(node -p "require('$SCRIPT_DIR/resources/cloud/cloud.json').comfyui.repo" 2>/dev/null || echo https://github.com/Comfy-Org/ComfyUI)"

  if [ -f "$dir/main.py" ]; then
    note "ComfyUI already in $dir — leaving the clone alone, checking the rest."
  else
    [ -e "$dir" ] && [ "$(ls -A "$dir" 2>/dev/null)" ] && die "$dir exists and isn't empty — pick another with --comfyui-dir"
    say "Cloning ComfyUI $tag into $dir…"
    run git clone --depth 1 --branch "$tag" "$repo" "$dir"
  fi
  [ "$DRY_RUN" = 1 ] || [ -f "$dir/main.py" ] || die "ComfyUI didn't land in $dir"

  say "Python environment in $dir/venv…"
  if [ "$DRY_RUN" = 1 ]; then
    printf '+ python3 -m venv %s/venv\n' "$dir"
  elif [ ! -x "$dir/venv/bin/python" ]; then
    python3 -m venv "$dir/venv"
  fi

  if nvidia_here; then
    torch_index="$(node -p "require('$SCRIPT_DIR/resources/cloud/cloud.json').torch.index" 2>/dev/null || echo https://download.pytorch.org/whl/cu128)"
    torch_pkgs="$(node -p "require('$SCRIPT_DIR/resources/cloud/cloud.json').torch.packages.join(' ')" 2>/dev/null || echo 'torch torchvision torchaudio')"
    say "GPU found — torch (pinned CUDA build: $torch_pkgs)"
  else
    torch_index="https://download.pytorch.org/whl/cpu"
    torch_pkgs="torch torchvision torchaudio"
    say "no NVIDIA GPU — torch CPU build (renders won't run; the design canvas and cloud rendering still work)"
  fi
  if [ "$DRY_RUN" = 1 ]; then
    printf '+ %s/venv/bin/pip install %s --index-url %s\n' "$dir" "$torch_pkgs" "$torch_index"
    printf '+ %s/venv/bin/pip install -r %s/requirements.txt (torch family filtered out)\n' "$dir" "$dir"
  else
    "$dir/venv/bin/python" -m pip install --disable-pip-version-check -q "$torch_pkgs" --index-url "$torch_index"
    grep -viE '^[[:space:]]*(torch|torchvision|torchaudio|xformers|triton)([^A-Za-z0-9_.-]|$)' "$dir/requirements.txt" > /tmp/iv-comfy-req.txt || true
    [ -s /tmp/iv-comfy-req.txt ] && "$dir/venv/bin/python" -m pip install --disable-pip-version-check -q -r /tmp/iv-comfy-req.txt
  fi

  if have_node; then
    say "Installing Techlit Studio's node packs…"
    if [ "$DRY_RUN" = 1 ]; then
      printf '+ node %s/scripts/install-comfy-packs.mjs %s %s/venv/bin/python\n' "$SCRIPT_DIR" "$dir" "$dir"
    else
      node "$SCRIPT_DIR/scripts/install-comfy-packs.mjs" "$dir" "$dir/venv/bin/python"
    fi
  else
    note "node isn't installed — skipping the node packs here; the app installs them on first launch (Settings → Setup → Node packs)."
  fi

  if [ "$WANT_MODELS" = 1 ]; then
    step_models "$dir"
  else
    note ""
    note "Models: not downloading now (about 60 GB). The app downloads them in Settings → Setup on first"
    note "launch, or rerun: ./install.sh --models"
  fi
  if [ "$WANT_LORAS" = 1 ]; then
    step_loras "$dir"
  else
    note "Tested H3 LoRAs (Camera Motion, Natural Face Speech, Spatial Physics…): rerun with --recommended-loras,"
    note "or download them in the app under LoRAs → Recommended."
  fi
  note ""
  note "Local ComfyUI ready in $dir — Techlit Studio shows it under Settings → ComfyUI."
}

# Starts the local ComfyUI headless on a free port (so a running ComfyUI on 8188 or the Local editor on 8199 is
# never disturbed), runs "$@" with the base URL appended as the last argument, then stops that ComfyUI again.
with_headless_comfyui() {
  local dir="$1"; shift
  local port
  port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
  if [ "$DRY_RUN" = 1 ]; then
    printf '+ %s/venv/bin/python %s/main.py --listen 127.0.0.1 --port %s --disable-auto-launch &\n' "$dir" "$dir" "$port"
    printf '+ %s http://127.0.0.1:%s\n' "$*" "$port"
    return 0
  fi
  say "Starting ComfyUI headless on port $port…"
  "$dir/venv/bin/python" "$dir/main.py" --listen 127.0.0.1 --port "$port" --disable-auto-launch > /tmp/iv-install-comfy.log 2>&1 &
  local pid=$! up=0 rc=0
  for i in $(seq 1 90); do
    if curl -sf "http://127.0.0.1:$port/system_stats" >/dev/null 2>&1; then up=1; break; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 2
  done
  if [ "$up" != 1 ]; then
    kill "$pid" 2>/dev/null || true
    die "ComfyUI didn't start — the end of its log: $(tail -n 8 /tmp/iv-install-comfy.log 2>/dev/null || echo '(no log)')"
  fi
  "$@" "http://127.0.0.1:$port" || rc=$?
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  return "$rc"
}

step_models() {
  local dir="$1" gb
  have_node || die "--models needs Node.js (the downloader is part of this repo)"
  gb="$(node -p "const m=require('$SCRIPT_DIR/resources/models.json');Math.round(m.models.filter(x=>${MODELS_OPTIONAL:-0}||!x.optional).reduce((s,x)=>s+(x.size||0),0)/1e9)" 2>/dev/null || echo '?')"
  confirm "Download ~$gb GB of models into $dir now? (interrupted downloads resume)" || { note "skipping models — the app downloads them on first launch (Settings → Setup)"; return 0; }
  with_headless_comfyui "$dir" node "$SCRIPT_DIR/scripts/download-models.mjs" $([ "$MODELS_OPTIONAL" = 1 ] && echo --optional)
}

step_loras() {
  local dir="$1" gb
  have_node || die "--recommended-loras needs Node.js (the downloader is part of this repo)"
  gb="$(node --input-type=module -e "import('file://$SCRIPT_DIR/src/service/recommended.js').then((m) => console.log((m.RECOMMENDED.reduce((s, r) => s + r.size, 0) / 1e9).toFixed(1)))" 2>/dev/null || echo '1.2')"
  confirm "Download ~$gb GB of tested H3 LoRAs into $dir now? (Camera Motion, Natural Face Speech, Motion Continuity Repair, Spatial Physics, FPV, 360° Orbit, Transformation, Turnaround)" || { note "skipping LoRAs — get them anytime in LoRAs → Recommended"; return 0; }
  with_headless_comfyui "$dir" node "$SCRIPT_DIR/scripts/download-models.mjs" --loras
}

# --- 3b. optional in-app Local ComfyUI editor ----------------------------------
step_editor() {
  have_node || { note "node isn't installed — install the Local ComfyUI editor from the app's Local ComfyUI page instead."; return 0; }
  local data_dir="${XDG_CONFIG_HOME:-$HOME/.config}/Techlit Studio"
  say "Installing the Local ComfyUI editor (CPU-only RunPod clone, ~1 GB, no model weights)…"
  if [ "$DRY_RUN" = 1 ]; then
    printf '+ DesignComfy(%s).install()  # venv + CPU torch + ComfyUI + RunPod node packs + 0-byte model mirror\n' "$data_dir/design-comfy"
    return 0
  fi
  SCRIPT_DIR="$SCRIPT_DIR" DATA_DIR="$data_dir" node --input-type=module -e '
    import("node:url").then(async ({ pathToFileURL }) => {
      const { DesignComfy } = await import(pathToFileURL(process.env.SCRIPT_DIR + "/src/service/designcomfy.js").href)
      const d = new DesignComfy({
        dataDir: process.env.DATA_DIR,
        resourcesDir: process.env.SCRIPT_DIR + "/resources",
        onProgress: (p) => console.log(`  [${p.state}] ${p.detail || ""}`)
      })
      await d.install()
    }).catch((err) => { console.error(err.message); process.exit(1) })
  '
}

# --- 4. Hermes ----------------------------------------------------------------
step_hermes() {
  # The installer puts hermes and hermes-acp in ~/.local/bin (or ~/.hermes/bin); make them visible in this run.
  export PATH="$HOME/.local/bin:$HOME/.hermes/bin:$PATH"
  if [ -x "$HOME/.hermes/bin/hermes-acp" ] || [ -x "$HOME/.local/bin/hermes-acp" ] || command -v hermes-acp >/dev/null 2>&1; then
    note "Hermes is already installed."
  else
    say "Installing Hermes (the agent behind the chat and LookDev / Create prompt direction)…"
    if [ "$DRY_RUN" = 1 ]; then
      printf '+ curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash\n'
    else
      curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash
      hash -r
    fi
  fi
  if [ "$DRY_RUN" = 1 ]; then
    [ "$HERMES_SETUP" = 1 ] && printf '+ hermes setup && hermes model  # choose a model that accepts images\n'
    return 0
  fi
  if ! command -v hermes-acp >/dev/null 2>&1 && [ ! -x "$HOME/.hermes/bin/hermes-acp" ] && [ ! -x "$HOME/.local/bin/hermes-acp" ]; then
    note "Warning: hermes-acp isn't on PATH yet. Open a new terminal (or add ~/.local/bin to PATH) before launching $APP_NAME."
  fi
  if command -v hermes >/dev/null 2>&1; then
    if [ "$HERMES_SETUP" = 1 ] || { [ "$ASSUME_YES" = 0 ] && [ -t 0 ] && confirm "Run 'hermes setup' and 'hermes model' now? (pick a model that accepts images)"; }; then
      hermes setup || note "hermes setup didn't finish — run it by hand before using Hermes."
      hermes model || note "hermes model didn't finish — run it by hand and choose a vision-capable model."
    fi
  fi
  note "Hermes prompt direction (LookDev's 'Write / refine with writer' and Create's 'Enhance with Hermes') looks at"
  note "your Blender frames, reference pictures and previs frames: run 'hermes setup', then 'hermes model' and"
  note "choose a model that accepts images, then pick Hermes in Settings → Prompt writer (and Settings → You and your agent)."
}

# --- run ----------------------------------------------------------------------
note "Techlit Studio — one-click install (steps: $(echo $STEPS | sed 's/  */ /g'))"
want os && step_os
want app && step_app
want comfyui && step_comfyui
want editor && step_editor
want hermes && step_hermes
say ""
say "All done."
say ""
say "First launch walks you through the rest: the AI models download in Settings → Setup"
say "(or rerun this script with --models and --recommended-loras). RunPod/Modal keys are only needed for cloud rendering."
say ""
say "Look development & overnight renders:"
say "  • LookDev: drop a Blender frame (or the 3D-blockout storyboard frame) plus character/place references, set"
say "    each picture's role, and let Hermes write the photoreal repaint prompt. Approve a frame and send it to Create."
say "  • Create: attach reference pictures, LoRAs, RefMods, a guiding video or audio (all optional), pick roles,"
say "    then press 'Enhance with Hermes' to review the diff — and click 'Approve setup' on every shot."
say "  • Render queue → Approved overnight: run 'Check approved shots', then start the queue. Approved prompts"
say "    render as approved; render-time Hermes enhancements are checked, cached for retries, and fall back safely."
say "  • Local ComfyUI (sidebar): a CPU-only clone of your RunPod ComfyUI — same version, node packs and"
say "    mirrored model list — for editing Muse Director workflows free; edits save locally and sync to RunPod."
say "  • Render queue → Muse Director: pick your saved scene/shot workflows, run the up-front RunPod preflight,"
say "    and start an overnight queue with live progress, timings and GPU cost — RunPod shuts down when it ends."
