#!/usr/bin/env bash
# Add DREADMOOR to the application menu (per-user, no root needed).
#   tools/install-desktop.sh            install / update
#   tools/install-desktop.sh --remove   uninstall
set -euo pipefail

project="$(cd "$(dirname "$0")/.." && pwd)"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
desktop="$data/applications/dreadmoor.desktop"
sizes=(16 24 32 48 64 128 256 512)

if [[ "${1:-}" == "--remove" ]]; then
  rm -f "$desktop"
  for s in "${sizes[@]}"; do rm -f "$data/icons/hicolor/${s}x${s}/apps/dreadmoor.png"; done
  echo "Removed DREADMOOR from the application menu."
  exit 0
fi

uv="$(command -v uv)" || { echo "uv not found on PATH" >&2; exit 1; }

(cd "$project" && "$uv" run --quiet python tools/make_icon.py >/dev/null)
for s in "${sizes[@]}"; do
  install -Dm644 "$project/data/icons/$s.png" "$data/icons/hicolor/${s}x${s}/apps/dreadmoor.png"
done

install -d "$data/applications"
cat > "$desktop" <<DESKTOP
[Desktop Entry]
Version=1.0
Type=Application
Name=DREADMOOR
GenericName=Horror Platformer
Comment=A fiendishly hard knight-versus-the-undead platformer
Exec=$uv run --quiet --project "$project" dreadmoor
Path=$project
Icon=dreadmoor
Terminal=false
Categories=Game;ArcadeGame;
Keywords=platformer;retro;arcade;knight;horror;
StartupWMClass=dreadmoor
StartupNotify=true
DESKTOP

command -v update-desktop-database >/dev/null && update-desktop-database -q "$data/applications" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$data/icons/hicolor" || true
echo "Installed: $desktop"
