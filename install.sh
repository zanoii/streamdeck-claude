#!/bin/sh
# Links the plugin into Stream Deck and restarts the app (macOS).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
NAME="com.claudeusage.meter.sdPlugin"
DEST="$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins/$NAME"

if [ ! -d "$HERE/$NAME/node_modules/@elgato/streamdeck" ]; then
	(cd "$HERE/$NAME" && npm install --omit=dev)
fi

if [ -e "$DEST" ] && [ ! -L "$DEST" ]; then
	echo "An installed copy already exists (not a link): $DEST" >&2
	echo "Remove it first if you want to use this folder." >&2
	exit 1
fi
ln -sfn "$HERE/$NAME" "$DEST"
echo "Linked: $DEST -> $HERE/$NAME"

osascript -e 'quit app "Elgato Stream Deck"' 2>/dev/null || true
# Wait until the app has actually quit (max 20 s), otherwise "open" is ignored.
i=0
while pgrep -x "Stream Deck" >/dev/null && [ $i -lt 20 ]; do sleep 1; i=$((i + 1)); done
open -a "Elgato Stream Deck"
echo "Restarting Stream Deck. Look for the \"Claude\" category in the action list."
