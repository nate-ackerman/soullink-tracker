#!/bin/bash
# Installs (or updates) Soul Link Tracker on a Mac from the latest GitHub release.
#
#   curl -fsSL https://raw.githubusercontent.com/nate-ackerman/soullink-tracker/main/scripts/install-mac.sh | bash
#
# Downloaded with curl, the app isn't marked as from the internet, so macOS
# opens it without the "damaged" warning (no xattr needed). After this, the
# tracker updates itself.
set -euo pipefail

REPO="nate-ackerman/soullink-tracker"
APP="/Applications/Soul Link Tracker.app"

case "$(uname -m)" in
  arm64) ARCH=arm64 ;;
  *) ARCH=x64 ;;
esac

echo "Finding the latest Soul Link Tracker for this Mac ($ARCH)…"
URL="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
  | grep -o '"browser_download_url": *"[^"]*'"$ARCH"'\.dmg"' \
  | head -n 1 | sed 's/.*"\(https[^"]*\)"/\1/')"
if [ -z "$URL" ]; then
  echo "Couldn't find a Mac download in the latest release. If a release is still being built, try again in a few minutes." >&2
  exit 1
fi

TMP="$(mktemp -d)"
MNT="$TMP/mnt"
cleanup() { hdiutil detach "$MNT" -quiet 2>/dev/null || true; rm -rf "$TMP"; }
trap cleanup EXIT

echo "Downloading $(basename "$URL")…"
curl -fL --progress-bar -o "$TMP/app.dmg" "$URL"

mkdir -p "$MNT"
hdiutil attach -nobrowse -noautoopen -readonly -mountpoint "$MNT" "$TMP/app.dmg" >/dev/null
SRC="$(ls -d "$MNT"/*.app | head -n 1)"

if pgrep -xq "Soul Link Tracker"; then
  echo "Closing Soul Link Tracker…"
  osascript -e 'quit app "Soul Link Tracker"' 2>/dev/null || true
  sleep 2
fi

echo "Installing to /Applications…"
rm -rf "$APP"
ditto "$SRC" "$APP"
xattr -cr "$APP" 2>/dev/null || true

echo "Done. Opening Soul Link Tracker."
open "$APP"
